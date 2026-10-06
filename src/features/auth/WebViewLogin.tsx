import { useRef, useState } from 'react';
import { ActivityIndicator, Alert, View } from 'react-native';
import { WebView, type WebViewNavigation } from 'react-native-webview';

import { getAuthService } from '@/auth';
import { isAllowedNavigation, looksLoggedIn, webLoginUrl } from '@/sakai/config';

interface Props {
  baseUrl: string;
  onSignedIn?: () => void;
}

const hostOf = (url: string) => {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return null;
  }
};

/**
 * Strategy B: the university's own login page in a WebView (works for SSO and MFA). No JavaScript is
 * injected: success is detected from the URL, then confirmed with the session endpoint, and the
 * cookies are read natively. Navigation is limited to the university's domain; other hosts (an SSO
 * provider) need the user's explicit approval.
 */
export function WebViewLogin({ baseUrl, onSignedIn }: Props) {
  const [uri, setUri] = useState(webLoginUrl(baseUrl));
  const [loading, setLoading] = useState(true);
  const [extraHosts, setExtraHosts] = useState<string[]>([]);
  const verifying = useRef(false);

  function onNavigation(nav: WebViewNavigation) {
    if (nav.loading || verifying.current || !looksLoggedIn(nav.url, baseUrl)) return;
    verifying.current = true;
    getAuthService()
      .completeWebViewLogin(baseUrl)
      .then((ok) => {
        if (ok) onSignedIn?.();
      })
      .catch(() => {})
      .finally(() => {
        verifying.current = false;
      });
  }

  function onBlocked(url: string) {
    const host = hostOf(url);
    if (!host || !url.startsWith('https://')) return;
    Alert.alert(
      'Continue to another site?',
      `${host} is outside your university’s domain. Only continue if your university uses it for sign-in.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Continue',
          onPress: () => {
            setExtraHosts((h) => [...h, host]);
            setUri(url);
          },
        },
      ],
    );
  }

  return (
    <View className="flex-1">
      <WebView
        source={{ uri }}
        sharedCookiesEnabled
        thirdPartyCookiesEnabled
        setSupportMultipleWindows={false}
        originWhitelist={__DEV__ ? ['https://*', 'http://*'] : ['https://*']}
        onShouldStartLoadWithRequest={(req) => {
          if (isAllowedNavigation(req.url, baseUrl, extraHosts)) return true;
          onBlocked(req.url);
          return false;
        }}
        onNavigationStateChange={onNavigation}
        onLoadStart={() => setLoading(true)}
        onLoadEnd={() => setLoading(false)}
      />
      {loading ? (
        <View pointerEvents="none" className="absolute inset-x-0 top-4 items-center">
          <ActivityIndicator />
        </View>
      ) : null}
    </View>
  );
}
