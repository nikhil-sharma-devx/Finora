import { Redirect } from 'expo-router';

/** OAuth returns to finora://auth-callback; the sign-in flow reads the URL itself, so just go home. */
export default function AuthCallback() {
  return <Redirect href="/" />;
}
