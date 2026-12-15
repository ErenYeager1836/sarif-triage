import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Box, Button, Code, DynamicTable, EmptyState, Heading, Inline, Label, Link, Lozenge,
  SectionMessage, Spinner, Stack, Tab, TabList, TabPanel, Tabs, Text, TextArea, Textfield,
} from '@forge/react';
import { invoke } from '@forge/bridge';
import { SAMPLE_SARIF } from './sample';

const SEV_APPEARANCE = { CRITICAL: 'removed', HIGH: 'removed', MEDIUM: 'moved', LOW: 'inprogress' };
const STATUS_APPEARANCE = { 'In Progress': 'inprogress', Done: 'success' };

const head = {
  cells: [
    { key: 'issue', content: 'Issue' },
    { key: 'sev', content: 'Severity' },
    { key: 'rule', content: 'Rule' },
    { key: 'where', content: 'Location' },
    { key: 'graph', content: 'Blocking (Teamwork Graph)' },
    { key: 'status', content: 'Status' },
  ],
};

const Sev = ({ value }) => (
  <Lozenge appearance={SEV_APPEARANCE[value] ?? 'default'} isBold>{value}</Lozenge>
);

const blockingText = (f) => {
  const parts = [];
  if (f.blocks?.length) parts.push(`blocks ${f.blocks.join(', ')}`);
  if (f.blockedBy?.length) parts.push(`blocked by ${f.blockedBy.join(', ')}`);
  return parts.length ? parts.join(' · ') : 'none';
};

const App = () => {
  const [tab, setTab] = useState(0);
  const [projectKey, setProjectKey] = useState('DESIGN');
  const [sarif, setSarif] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);
  const [findings, setFindings] = useState([]);

  const refresh = async (key) => {
    setLoading(true);
    try {
      setFindings(await invoke('listFindings', { projectKey: key }));
    } catch (e) {
      setError(String(e?.message ?? e));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    refresh(undefined); // show findings from every project on first load
  }, []);

  const runImport = async () => {
    setBusy(true);
    setError(null);
    setResult(null);
    const key = projectKey.trim().toUpperCase();
    try {
      const r = await invoke('importSarif', { projectKey: key, sarifText: sarif });
      setResult(r);
      await refresh(undefined);
      setTab(0);
    } catch (e) {
      setError(String(e?.message ?? e));
    } finally {
      setBusy(false);
    }
  };

  const count = (sev) => findings.filter((f) => f.severity === sev).length;
  const blocking = findings.filter((f) => f.blocks?.length).length;

  const rows = findings.map((f) => ({
    key: f.key,
    cells: [
      { key: 'k', content: <Link href={`/browse/${f.key}`}>{f.key}</Link> },
      { key: 's', content: <Sev value={f.severity} /> },
      { key: 'r', content: <Code>{f.rule}</Code> },
      { key: 'w', content: <Text>{f.file}{f.line ? `:${f.line}` : ''}</Text> },
      { key: 'g', content: <Text>{blockingText(f)}</Text> },
      { key: 't', content: <Lozenge appearance={STATUS_APPEARANCE[f.status] ?? 'default'}>{f.status}</Lozenge> },
    ],
  }));

  return (
    <Stack space="space.200">
      <Text>
        Turn any SARIF 2.1.0 scan into deduplicated Jira issues, then ask the SARIF Triage Agent in Rovo what to fix first.
      </Text>

      {error && (
        <SectionMessage appearance="error" title="Something went wrong">
          <Text>{error}</Text>
        </SectionMessage>
      )}

      {result && (
        <SectionMessage appearance={result.failed ? 'warning' : 'success'} title="Import finished">
          <Text>
            {result.created} created, {result.duplicates} already existed, {result.total} findings in the file
            {result.skipped ? ` (${result.skipped} suppressed, passing or fixed results ignored)` : ''}.
            {result.failed ? ` ${result.failed} could not be created.` : ''}
            {result.remaining > 0 ? ` ${result.remaining} more are waiting: click Import again to continue.` : ''}
          </Text>
          {result.errors.map((m, i) => <Text key={i}>{m}</Text>)}
        </SectionMessage>
      )}

      <Tabs id="main-tabs" selected={tab} onChange={(i) => setTab(i)}>
        <TabList>
          <Tab>Findings ({findings.length})</Tab>
          <Tab>Import a scan</Tab>
        </TabList>

        <TabPanel>
          <Stack space="space.200">
            <Inline space="space.100" alignBlock="center">
              <Heading as="h3">Open findings</Heading>
              {count('CRITICAL') > 0 && <Lozenge appearance="removed" isBold>{count('CRITICAL')} critical</Lozenge>}
              {count('HIGH') > 0 && <Lozenge appearance="removed" isBold>{count('HIGH')} high</Lozenge>}
              {count('MEDIUM') > 0 && <Lozenge appearance="moved" isBold>{count('MEDIUM')} medium</Lozenge>}
              {count('LOW') > 0 && <Lozenge appearance="inprogress" isBold>{count('LOW')} low</Lozenge>}
              {blocking > 0 && <Lozenge appearance="new">{blocking} blocking other work</Lozenge>}
              <Button onClick={() => refresh(undefined)}>Refresh</Button>
            </Inline>

            {loading ? (
              <Spinner label="Loading findings" />
            ) : findings.length === 0 ? (
              <EmptyState
                header="No findings yet"
                description="Import a SARIF file, or load the sample scan to try it out."
                primaryAction={<Button appearance="primary" onClick={() => setTab(1)}>Import a scan</Button>}
              />
            ) : (
              <DynamicTable head={head} rows={rows} />
            )}
          </Stack>
        </TabPanel>

        <TabPanel>
          <Stack space="space.200">
            <Box>
              <Label labelFor="project">Jira project key</Label>
              <Textfield id="project" value={projectKey} onChange={(e) => setProjectKey(e.target.value)} />
            </Box>
            <Box>
              <Label labelFor="sarif">SARIF file contents (JSON)</Label>
              <TextArea
                id="sarif"
                value={sarif}
                onChange={(e) => setSarif(e.target.value)}
                placeholder="Paste the contents of results.sarif here"
              />
            </Box>
            <Inline space="space.100">
              <Button appearance="primary" isLoading={busy} isDisabled={!sarif.trim()} onClick={runImport}>
                Import findings
              </Button>
              <Button onClick={() => setSarif(SAMPLE_SARIF)}>Load sample scan</Button>
            </Inline>
          </Stack>
        </TabPanel>
      </Tabs>
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
