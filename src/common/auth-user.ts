/** The signed-in caller, taken from the verified Firebase ID token. */
export interface AuthUser {
  uid: string;
  email: string | null;
  phone: string | null;
  name: string | null;
  picture: string | null;
  /** When the user last signed in (not when the token was refreshed), in seconds since the epoch. */
  authTime: number;
}
