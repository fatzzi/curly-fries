import { useState } from 'react';
import { Switch, Text, View } from 'react-native';

import { getAuthService } from '@/auth';
import { describeError } from '@/auth/messages';
import { Body, Button, Card, ErrorText, Screen, TextField } from '@/components/ui';
import { redact } from '@/lib/redact';
import { shareText } from '@/lib/share';
import type { RawResponse } from '@/sakai/client';
import { paths } from '@/sakai/endpoints/paths';
import type { CapabilityReport, ProbeResult } from '@/sakai/probe';

const MAX_SHOWN = 20_000;

interface Opened {
  path: string;
  res: RawResponse;
}

/**
 * Developer tools: runs the capability probe and shows raw responses so they can be compared with
 * the real server (and shared when something doesn't match). Raw responses contain personal data;
 * "Hide personal details" is on by default and masks names, emails and ids before sharing.
 */
export default function DebugScreen() {
  const auth = getAuthService();
  const client = auth.getClient();
  const [report, setReport] = useState<CapabilityReport | null>(() => auth.getStoredReport());
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [opened, setOpened] = useState<Opened | null>(null);
  const [hide, setHide] = useState(true);
  const [custom, setCustom] = useState('/direct/');
  const [notice, setNotice] = useState<string | null>(null);

  if (!client) {
    return (
      <Screen edges={['bottom']}>
        <Body>
          Developer tools need a connection to a real Sakai server. Sign in first (they are not
          available in demo mode).
        </Body>
      </Screen>
    );
  }

  async function runProbe() {
    setRunning(true);
    setError(null);
    try {
      setReport(await auth.probeNow());
    } catch (e) {
      setError(describeError(e));
    } finally {
      setRunning(false);
    }
  }

  async function open(path: string) {
    setError(null);
    try {
      setOpened({ path, res: await client!.getRaw(path) });
    } catch (e) {
      setError(describeError(e));
    }
  }

  function openCustom() {
    const p = custom.trim();
    // Same-server paths only: an absolute URL could send the session cookie elsewhere.
    if (!p.startsWith('/') || p.startsWith('//') || p.includes('://')) {
      setError('Enter a path on this server, starting with "/" (for example /direct/site.json).');
      return;
    }
    void open(p);
  }

  const body = opened ? (hide ? redact(opened.res.text) : opened.res.text) : '';

  async function share() {
    if (!opened) return;
    const head = [
      `GET ${opened.path}`,
      `status ${opened.res.status}, ${opened.res.contentType || 'no content-type'}, ${opened.res.ms} ms, ${opened.res.text.length} chars`,
      hide ? '(personal details hidden)' : '(NOT redacted)',
      '',
    ].join('\n');
    try {
      setNotice(await shareText(head + body));
    } catch {
      setNotice('Could not share. Select the text above and copy it instead.');
    }
  }

  return (
    <Screen edges={['bottom']}>
      <Body>Server: {client.baseUrl}</Body>
      <Button title="Run capability probe" onPress={runProbe} loading={running} />
      {error ? <ErrorText>{error}</ErrorText> : null}

      {report ? (
        <Card>
          <Text className="text-base font-semibold text-ink dark:text-ink-dark">
            Probe results ({new Date(report.probedAt).toLocaleString()})
          </Text>
          <Body>
            Tap a row to see the raw response. Sample course: {report.siteId ?? 'none found'}
          </Body>
          {report.results.map((r) => (
            <ResultRow key={r.id} r={r} onOpen={() => r.path && open(r.path)} />
          ))}
        </Card>
      ) : (
        <Body>No probe has run yet.</Body>
      )}

      <Card>
        <Text className="text-base font-semibold text-ink dark:text-ink-dark">Fetch any path</Text>
        <TextField
          label="Path"
          value={custom}
          onChangeText={setCustom}
          keyboardType="url"
          onSubmitEditing={openCustom}
        />
        <Button title="Fetch" variant="secondary" onPress={openCustom} />
        <Button
          title="Fetch /direct/describe"
          variant="secondary"
          onPress={() => open(paths.describe)}
        />
      </Card>

      {opened ? (
        <Card>
          <Text className="text-base font-semibold text-ink dark:text-ink-dark">{opened.path}</Text>
          <Body>
            HTTP {opened.res.status} · {opened.res.contentType || 'no content-type'} ·{' '}
            {opened.res.ms} ms · {opened.res.text.length} chars
          </Body>
          <View className="flex-row items-center justify-between gap-3">
            <Text className="flex-1 text-base text-ink dark:text-ink-dark">
              Hide personal details
            </Text>
            <Switch
              value={hide}
              onValueChange={setHide}
              accessibilityLabel="Hide personal details"
            />
          </View>
          <Text selectable className="font-mono text-xs text-ink dark:text-ink-dark">
            {body.length > MAX_SHOWN
              ? `${body.slice(0, MAX_SHOWN)}\n… (${body.length - MAX_SHOWN} more characters; Share sends everything)`
              : body}
          </Text>
          <Button title="Share" onPress={share} />
          {notice ? <Body>{notice}</Body> : null}
        </Card>
      ) : null}
    </Screen>
  );
}

function ResultRow({ r, onOpen }: { r: ProbeResult; onOpen: () => void }) {
  const mark = r.kind === 'skipped' ? '–' : r.ok ? '✓' : '✗';
  const detail =
    r.kind === 'skipped'
      ? (r.note ?? 'skipped')
      : [
          r.status ? `HTTP ${r.status}` : r.kind,
          r.itemCount !== null ? `${r.itemCount} items` : null,
          r.ms !== null ? `${r.ms} ms` : null,
          r.note,
        ]
          .filter(Boolean)
          .join(' · ');
  return (
    <Text
      accessibilityRole="button"
      accessibilityLabel={`${r.label}: ${r.ok ? 'works' : 'not available'}`}
      onPress={r.path ? onOpen : undefined}
      className="min-h-[44px] py-2 text-base text-ink dark:text-ink-dark"
    >
      {mark} {r.label}
      {'\n'}
      <Text className="text-sm text-ink-muted dark:text-ink-muted-dark">
        {r.path ?? ''} {detail}
      </Text>
    </Text>
  );
}
