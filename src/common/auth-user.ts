/** The signed-in caller, taken from the verified Firebase ID token. */
export interface AuthUser {
  uid: string;
  email: string | null;
  phone: string | null;
  name: string | null;
  picture: string | null;
}
