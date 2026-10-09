import { Body, Screen } from '@/components/ui';

/** Browser (WebView) login doesn't exist on the web build: the page itself is the browser. */
export function WebViewLogin(_props: { baseUrl: string; onSignedIn?: () => void }) {
  return (
    <Screen>
      <Body>
        Browser sign-in is only available in the Android app. Use your username and password.
      </Body>
    </Screen>
  );
}
