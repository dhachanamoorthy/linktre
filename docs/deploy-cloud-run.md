# Deploying the API to Google Cloud Run

Cloud Run runs the container from the `Dockerfile`, wakes from idle in 1–3 seconds, and has a free
monthly quota (check the current numbers on the [pricing page](https://cloud.google.com/run/pricing)).
It needs a billing account, so set a budget alert first (step 2).

The API authenticates to Firebase with the Cloud Run service's own identity: set `PROJECT_ID` and
**leave `PROJECT_CLIENT_EMAIL` and `PROJECT_KEY` unset**. No key exists to leak. (`firebase.app.ts`
falls back to Google's application default credentials when only `PROJECT_ID` is set.)

Below, `PROJECT` is your Firebase project id and `REGION` is a Cloud Run region close to your
Firestore location (for example `asia-south1`, `us-central1`, `europe-west1`).

## 1. One-time setup

```bash
brew install --cask google-cloud-sdk        # or see cloud.google.com/sdk
gcloud auth login
gcloud config set project PROJECT
```

Upgrade the Firebase project to the **Blaze** (pay-as-you-go) plan in the Firebase console, then:

```bash
gcloud services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com
```

## 2. Budget alert (do this before deploying)

Google Cloud console → Billing → Budgets & alerts → Create budget → for example $1 per month, alert
at 50%, 90% and 100%. A budget alert does not stop spending; it emails you.

## 3. Give the service an identity with the right access

```bash
gcloud iam service-accounts create linkpost-api --display-name "Linkpost API"
SA=linkpost-api@PROJECT.iam.gserviceaccount.com

# Read and write Firestore
gcloud projects add-iam-policy-binding PROJECT --member "serviceAccount:$SA" --role roles/datastore.user
# Verify ID tokens, including the revocation check; delete users' accounts (DELETE /me)
gcloud projects add-iam-policy-binding PROJECT --member "serviceAccount:$SA" --role roles/firebaseauth.admin
# Delete a user's uploaded images (DELETE /me). BUCKET is the dashboard's VITE_FIREBASE_STORAGE_BUCKET
gcloud storage buckets add-iam-policy-binding gs://BUCKET --member "serviceAccount:$SA" --role roles/storage.objectAdmin
```

## 4. Deploy

From the `linktre` repo (builds the `Dockerfile` in the cloud, no local Docker needed):

```bash
gcloud run deploy linkpost-api \
  --source . \
  --region REGION \
  --service-account linkpost-api@PROJECT.iam.gserviceaccount.com \
  --allow-unauthenticated \
  --max-instances 3 \
  --set-env-vars "PROJECT_ID=PROJECT,CORS_ORIGINS=https://<dashboard-origin>,https://<public-site-origin>"
```

Notes:
- `--allow-unauthenticated` is required: the dashboard and public site call the API from browsers.
  The API checks Firebase tokens itself.
- `--max-instances 3` caps cost, and keeps the in-memory rate limiter meaningful (it is per instance).
- Account deletion needs the bucket's name, without `gs://`:
  `gcloud run services update linkpost-api --region REGION --update-env-vars STORAGE_BUCKET=BUCKET`.
  Without it `DELETE /me` answers 503 and deletes nothing. A service created before this feature also
  needs the two roles from step 3 that allow deleting.
- A comma inside `--set-env-vars` separates variables, so for several origins use a different
  delimiter: `--set-env-vars "^@^PROJECT_ID=PROJECT@CORS_ORIGINS=https://a.app,https://b.app"`.
- Set a secret `ANALYTICS_SALT` (salt of the hashed visitor ids that de-duplicate views and clicks) once:
  `gcloud run services update linkpost-api --region REGION --update-env-vars ANALYTICS_SALT=$(openssl rand -hex 32)`.
  Without it the API logs a warning and uses a development default. Changing it only resets the
  de-duplication for the current day.
- Countries in the analytics stay `unknown` on plain Cloud Run, which adds no country header. If a CDN or
  load balancer in front sets one (and overwrites what clients send), name it with
  `--update-env-vars ANALYTICS_COUNTRY_HEADER=cf-ipcountry` (or your header). Behind such a proxy,
  note that `trust proxy` is one hop, so the client IP the API sees may be the proxy's (see AGENTS.md
  Known limitations).
- The command prints the service URL (`https://linkpost-api-<hash>-<region>.a.run.app`).

Check it:

```bash
curl https://<service-url>/health
curl https://<service-url>/public/trees/nobody     # 404 TREE_NOT_FOUND
curl https://<service-url>/trees                   # 401 TOKEN_MISSING
```

## 5. Point the frontends at it

- Netlify (dashboard): `VITE_API_URL=https://<service-url>`, then redeploy.
- Vercel (public site): `NEXT_PUBLIC_API_URL=https://<service-url>`, then redeploy.

## 6. Optional: remove the wake-up delay

```bash
gcloud run services update linkpost-api --region REGION --min-instances 1
```

One always-warm instance costs a few dollars a month (idle instances are billed at a lower rate).
Worth it before you promote the site: the public page calls the API for every page it renders.

## Automatic deploys

`.github/workflows/api.yml` tests every pull request. A push to `master` runs the same tests, builds the
image, deploys it without traffic, checks `/health` and Firestore on it, and only then sends it traffic.
If any step fails, the version that was running keeps running. Rules and indexes are not deployed by it.

GitHub signs in with Workload Identity Federation, so there is no key to store. One-time setup:

```bash
PROJECT=link-tre; NUMBER=698172450367; REGION=us-central1
REPO_ID=445265775        # gh api repos/OWNER/linktre -q .id
DEPLOYER=github-deployer@$PROJECT.iam.gserviceaccount.com

gcloud services enable sts.googleapis.com iamcredentials.googleapis.com --project $PROJECT

# Trust GitHub's tokens, but only for this repository's master branch
gcloud iam workload-identity-pools create github --location global --project $PROJECT
gcloud iam workload-identity-pools providers create-oidc linktre --project $PROJECT \
  --location global --workload-identity-pool github \
  --issuer-uri https://token.actions.githubusercontent.com \
  --attribute-mapping "google.subject=assertion.sub,attribute.repository_id=assertion.repository_id" \
  --attribute-condition "assertion.repository_id=='$REPO_ID' && assertion.ref=='refs/heads/master'"

# An identity limited to deploying this service
gcloud iam service-accounts create github-deployer --display-name "GitHub deploys" --project $PROJECT
gcloud iam service-accounts add-iam-policy-binding $DEPLOYER --project $PROJECT \
  --role roles/iam.workloadIdentityUser \
  --member "principalSet://iam.googleapis.com/projects/$NUMBER/locations/global/workloadIdentityPools/github/attribute.repository_id/$REPO_ID"
gcloud artifacts repositories add-iam-policy-binding cloud-run-source-deploy --project $PROJECT \
  --location $REGION --member "serviceAccount:$DEPLOYER" --role roles/artifactregistry.writer
gcloud run services add-iam-policy-binding linkpost-api --project $PROJECT \
  --region $REGION --member "serviceAccount:$DEPLOYER" --role roles/run.developer
gcloud iam service-accounts add-iam-policy-binding linkpost-api@$PROJECT.iam.gserviceaccount.com \
  --project $PROJECT --member "serviceAccount:$DEPLOYER" --role roles/iam.serviceAccountUser
```

Roll back by sending traffic to an earlier revision. The next deploy moves traffic to the latest again.

```bash
gcloud run revisions list --service linkpost-api --region REGION
gcloud run services update-traffic linkpost-api --region REGION --to-revisions REVISION=100
```

To deploy by hand, run the command in step 4 again. To change a variable, use
`gcloud run services update linkpost-api --region REGION --update-env-vars NAME=value`.

## Rules, indexes and the user migration

`firestore:indexes` also deploys the TTL policy on `visitors.expiresAt` (`firestore.indexes.json`), which
deletes the analytics de-duplication markers after two days. Without it they are harmless but pile up.
It also turns off single-field indexes on fields nothing queries (the markers' times and the daily maps),
which saves index writes and keeps the per-document index-entry limit away from the growing maps.

```bash
npx firebase deploy --only firestore:rules,firestore:indexes,storage --project PROJECT

# Local migration with your own Google login, no key file needed:
gcloud auth application-default login
PROJECT_ID=PROJECT npm run migrate:users -- --dry-run
PROJECT_ID=PROJECT npm run migrate:users
```

## Troubleshooting

- **`Missing Firebase credentials`** in the logs: `PROJECT_ID` is not set on the service.
- **`PERMISSION_DENIED` from Firestore or token checks**: the service account misses a role from step 3.
  Roles can take a minute to apply.
- **CORS errors in the browser**: `CORS_ORIGINS` must list the exact origins (`https://`, no trailing slash).
- **Logs**: `gcloud run services logs read linkpost-api --region REGION --limit 50`.
