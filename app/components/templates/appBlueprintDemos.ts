import { buildViteReactFiles, type BlueprintProjectSpec } from './blueprintShared';

export const APP_BLUEPRINT_DEMOS: Record<string, BlueprintProjectSpec> = {
  'react-dashboard': {
    id: 'react-dashboard',
    title: 'React App',
    description: 'Sleek analytics dashboard with dark mode, interactive charts, and responsive sidebar.',
    files: buildViteReactFiles({
      name: 'pulse-analytics-dashboard',
      title: 'PulseMetrics — Analytics Dashboard',
      stylesCss: `
.shell { display: grid; grid-template-columns: 240px 1fr; min-height: 100vh; }
.sidebar { background: #0d0e16; border-right: 1px solid var(--border); padding: 22px 16px; display: flex; flex-direction: column; justify-content: space-between; }
.nav-item { display: flex; align-items: center; gap: 10px; width: 100%; padding: 10px 12px; border-radius: 10px; border: 1px solid transparent; background: transparent; color: var(--muted); font-size: 14px; font-weight: 500; cursor: pointer; text-align: left; }
.nav-item:hover { color: var(--text); background: rgba(255,255,255,0.04); }
.nav-item.active { color: #ffffff; background: var(--accent-soft); border-color: rgba(99,102,241,0.35); }
.main { padding: 28px 32px; max-width: 1280px; }
.topbar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 16px; margin-bottom: 24px; }
.seg { display: inline-flex; background: var(--surface); border: 1px solid var(--border); border-radius: 10px; padding: 3px; gap: 4px; }
.seg button { border: 0; background: transparent; color: var(--muted); font-size: 13px; font-weight: 600; padding: 6px 12px; border-radius: 7px; cursor: pointer; }
.seg button.active { background: var(--accent); color: #ffffff; }
.chart-bars { display: grid; grid-template-columns: repeat(7, 1fr); gap: 12px; align-items: end; height: 190px; padding-top: 16px; }
.bar-col { display: flex; flex-direction: column; align-items: center; gap: 8px; height: 100%; justify-content: end; }
.bar { width: 100%; max-width: 44px; border-radius: 8px 8px 4px 4px; background: linear-gradient(180deg, #818cf8, #4f46e5); transition: height 0.25s ease; }
.table-wrap { overflow-x: auto; }
table { width: 100%; border-collapse: collapse; font-size: 14px; }
th, td { padding: 12px 10px; text-align: left; border-bottom: 1px solid var(--border); }
th { color: var(--muted); font-weight: 600; font-size: 12px; text-transform: uppercase; letter-spacing: 0.04em; }
.status { display: inline-block; font-size: 12px; font-weight: 600; padding: 3px 9px; border-radius: 6px; }
.status.paid { background: rgba(16, 185, 129, 0.14); color: #34d399; }
.status.pending { background: rgba(245, 158, 11, 0.14); color: #fbbf24; }
@media (max-width: 860px) {
  .shell { grid-template-columns: 1fr; }
  .sidebar { border-right: 0; border-bottom: 1px solid var(--border); }
}
`,
      appTsx: `import { useMemo, useState } from 'react';
import { BarChart3, CreditCard, LayoutDashboard, Search, Settings, TrendingUp, Users } from 'lucide-react';

type RangeKey = '7d' | '30d' | '90d';
type SectionKey = 'overview' | 'revenue' | 'customers' | 'settings';

const RANGE_DATA: Record<
  RangeKey,
  {
    kpis: { label: string; value: string; delta: string }[];
    series: { label: string; value: number }[];
  }
> = {
  '7d': {
    kpis: [
      { label: 'Net Revenue', value: '$48,290', delta: '+14.2%' },
      { label: 'Active Workspaces', value: '1,842', delta: '+8.6%' },
      { label: 'Trial Conversion', value: '24.8%', delta: '+2.1%' },
      { label: 'Avg. Response Time', value: '142ms', delta: '-11ms' },
    ],
    series: [
      { label: 'Mon', value: 52 },
      { label: 'Tue', value: 68 },
      { label: 'Wed', value: 61 },
      { label: 'Thu', value: 84 },
      { label: 'Fri', value: 92 },
      { label: 'Sat', value: 74 },
      { label: 'Sun', value: 88 },
    ],
  },
  '30d': {
    kpis: [
      { label: 'Net Revenue', value: '$184,600', delta: '+19.4%' },
      { label: 'Active Workspaces', value: '3,410', delta: '+12.3%' },
      { label: 'Trial Conversion', value: '27.4%', delta: '+3.5%' },
      { label: 'Avg. Response Time', value: '136ms', delta: '-18ms' },
    ],
    series: [
      { label: 'W1', value: 48 },
      { label: 'W2', value: 62 },
      { label: 'W3', value: 78 },
      { label: 'W4', value: 95 },
      { label: 'W5', value: 84 },
      { label: 'W6', value: 91 },
      { label: 'W7', value: 98 },
    ],
  },
  '90d': {
    kpis: [
      { label: 'Net Revenue', value: '$542,180', delta: '+28.7%' },
      { label: 'Active Workspaces', value: '6,920', delta: '+24.0%' },
      { label: 'Trial Conversion', value: '29.1%', delta: '+4.8%' },
      { label: 'Avg. Response Time', value: '129ms', delta: '-24ms' },
    ],
    series: [
      { label: 'Jan', value: 44 },
      { label: 'Feb', value: 56 },
      { label: 'Mar', value: 65 },
      { label: 'Apr', value: 71 },
      { label: 'May', value: 82 },
      { label: 'Jun', value: 89 },
      { label: 'Jul', value: 96 },
    ],
  },
};

const TRANSACTIONS = [
  { id: 'INV-3084', customer: 'Northstar Labs', plan: 'Scale Annual', amount: '$2,400', status: 'paid', date: 'Today, 11:20 AM' },
  { id: 'INV-3083', customer: 'Kiteway Systems', plan: 'Team Monthly', amount: '$480', status: 'paid', date: 'Today, 09:05 AM' },
  { id: 'INV-3082', customer: 'Brampton Studio', plan: 'Growth Monthly', amount: '$290', status: 'pending', date: 'Yesterday' },
  { id: 'INV-3081', customer: 'Solstice Health', plan: 'Enterprise', amount: '$4,900', status: 'paid', date: 'Yesterday' },
  { id: 'INV-3080', customer: 'Verve Commerce', plan: 'Team Monthly', amount: '$480', status: 'paid', date: '2 days ago' },
];

export default function App() {
  const [section, setSection] = useState<SectionKey>('overview');
  const [range, setRange] = useState<RangeKey>('30d');
  const [query, setQuery] = useState('');
  const [digestEnabled, setDigestEnabled] = useState(true);
  const [workspaceName, setWorkspaceName] = useState('PulseMetrics Production');

  const current = RANGE_DATA[range];

  const filteredTx = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return TRANSACTIONS;
    return TRANSACTIONS.filter(
      (tx) =>
        tx.customer.toLowerCase().includes(q) ||
        tx.plan.toLowerCase().includes(q) ||
        tx.id.toLowerCase().includes(q),
    );
  }, [query]);

  return (
    <div className="shell">
      <aside className="sidebar">
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '4px 8px 22px' }}>
            <div style={{ width: 32, height: 32, borderRadius: 9, background: '#6366f1', display: 'grid', placeItems: 'center', fontWeight: 700 }}>
              P
            </div>
            <div>
              <div style={{ fontSize: 15, fontWeight: 700 }}>PulseMetrics</div>
              <div style={{ fontSize: 12, color: 'var(--muted)' }}>SaaS Telemetry</div>
            </div>
          </div>

          <nav style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <button type="button" className={\`nav-item \${section === 'overview' ? 'active' : ''}\`} onClick={() => setSection('overview')}>
              <LayoutDashboard size={16} /> Overview
            </button>
            <button type="button" className={\`nav-item \${section === 'revenue' ? 'active' : ''}\`} onClick={() => setSection('revenue')}>
              <CreditCard size={16} /> Revenue
            </button>
            <button type="button" className={\`nav-item \${section === 'customers' ? 'active' : ''}\`} onClick={() => setSection('customers')}>
              <Users size={16} /> Customers
            </button>
            <button type="button" className={\`nav-item \${section === 'settings' ? 'active' : ''}\`} onClick={() => setSection('settings')}>
              <Settings size={16} /> Settings
            </button>
          </nav>
        </div>

        <div className="card" style={{ padding: 14, background: 'var(--surface-alt)' }}>
          <div style={{ fontSize: 12, color: 'var(--muted)' }}>Monthly Quota</div>
          <div style={{ fontSize: 16, fontWeight: 700, marginTop: 4 }}>84% utilized</div>
          <div style={{ height: 6, borderRadius: 99, background: 'rgba(255,255,255,0.08)', marginTop: 10, overflow: 'hidden' }}>
            <div style={{ width: '84%', height: '100%', background: '#6366f1' }} />
          </div>
        </div>
      </aside>

      <main className="main">
        <header className="topbar">
          <div>
            <h1 style={{ fontSize: 24, fontWeight: 700, letterSpacing: '-0.02em' }}>
              {section === 'overview' && 'Executive Overview'}
              {section === 'revenue' && 'Revenue & Billing'}
              {section === 'customers' && 'Customer Accounts'}
              {section === 'settings' && 'Workspace Settings'}
            </h1>
            <p style={{ fontSize: 14, color: 'var(--muted)' }}>{workspaceName} — Live cohort reporting</p>
          </div>

          <div className="seg" role="group" aria-label="Timeframe">
            {(['7d', '30d', '90d'] as RangeKey[]).map((key) => (
              <button key={key} type="button" className={range === key ? 'active' : ''} onClick={() => setRange(key)}>
                {key.toUpperCase()}
              </button>
            ))}
          </div>
        </header>

        {section !== 'settings' ? (
          <>
            <section className="grid-4" style={{ marginBottom: 20 }}>
              {current.kpis.map((item) => (
                <div key={item.label} className="card">
                  <div style={{ fontSize: 13, color: 'var(--muted)' }}>{item.label}</div>
                  <div style={{ fontSize: 26, fontWeight: 700, marginTop: 8, letterSpacing: '-0.02em' }}>{item.value}</div>
                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4, marginTop: 8, fontSize: 12, color: '#34d399', fontWeight: 600 }}>
                    <TrendingUp size={13} /> {item.delta} vs prior period
                  </div>
                </div>
              ))}
            </section>

            <section className="grid-2" style={{ marginBottom: 20 }}>
              <div className="card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                  <div>
                    <h2 style={{ fontSize: 16, fontWeight: 600 }}>Recurring Revenue Velocity</h2>
                    <p style={{ fontSize: 13, color: 'var(--muted)' }}>Normalized index across {range.toUpperCase()}</p>
                  </div>
                  <BarChart3 size={18} color="#818cf8" />
                </div>
                <div className="chart-bars">
                  {current.series.map((bar) => (
                    <div key={bar.label} className="bar-col">
                      <div className="bar" style={{ height: \`\${bar.value}%\` }} title={\`\${bar.label}: \${bar.value}%\`} />
                      <span style={{ fontSize: 12, color: 'var(--muted)' }}>{bar.label}</span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="card" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
                <div>
                  <h2 style={{ fontSize: 16, fontWeight: 600 }}>Acquisition Channels</h2>
                  <p style={{ fontSize: 13, color: 'var(--muted)', marginBottom: 18 }}>Attribution share for active signups</p>
                  {[
                    { name: 'Organic Search', pct: 46, color: '#6366f1' },
                    { name: 'Partner Referrals', pct: 28, color: '#22d3ee' },
                    { name: 'Product-Led Viral', pct: 18, color: '#34d399' },
                    { name: 'Direct & Events', pct: 8, color: '#f59e0b' },
                  ].map((ch) => (
                    <div key={ch.name} style={{ marginBottom: 14 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, marginBottom: 5 }}>
                        <span>{ch.name}</span>
                        <span style={{ fontWeight: 600 }}>{ch.pct}%</span>
                      </div>
                      <div style={{ height: 7, borderRadius: 99, background: 'rgba(255,255,255,0.07)' }}>
                        <div style={{ width: \`\${ch.pct}%\`, height: '100%', borderRadius: 99, background: ch.color }} />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </section>

            <section className="card">
              <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginBottom: 16 }}>
                <div>
                  <h2 style={{ fontSize: 16, fontWeight: 600 }}>Recent Invoices</h2>
                  <p style={{ fontSize: 13, color: 'var(--muted)' }}>{filteredTx.length} records shown</p>
                </div>
                <div style={{ position: 'relative', width: 260, maxWidth: '100%' }}>
                  <Search size={15} style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)', color: 'var(--muted)' }} />
                  <input
                    className="input"
                    style={{ paddingLeft: 36 }}
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Filter customer or plan..."
                  />
                </div>
              </div>

              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Invoice</th>
                      <th>Account</th>
                      <th>Tier</th>
                      <th>Amount</th>
                      <th>Status</th>
                      <th>Timestamp</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredTx.map((tx) => (
                      <tr key={tx.id}>
                        <td style={{ fontWeight: 600 }}>{tx.id}</td>
                        <td>{tx.customer}</td>
                        <td style={{ color: 'var(--muted)' }}>{tx.plan}</td>
                        <td style={{ fontWeight: 600 }}>{tx.amount}</td>
                        <td>
                          <span className={\`status \${tx.status}\`}>{tx.status === 'paid' ? 'Paid' : 'Pending'}</span>
                        </td>
                        <td style={{ color: 'var(--muted)' }}>{tx.date}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </>
        ) : (
          <section className="card" style={{ maxWidth: 620 }}>
            <h2 style={{ fontSize: 17, fontWeight: 600, marginBottom: 14 }}>General Configuration</h2>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <label style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13 }}>
                <span style={{ color: 'var(--muted)' }}>Workspace Display Name</span>
                <input className="input" value={workspaceName} onChange={(e) => setWorkspaceName(e.target.value)} />
              </label>

              <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px 14px', borderRadius: 12, border: '1px solid var(--border)', background: 'var(--bg)', cursor: 'pointer' }}>
                <div>
                  <div style={{ fontSize: 14, fontWeight: 600 }}>Weekly Executive Digest</div>
                  <div style={{ fontSize: 12, color: 'var(--muted)' }}>Send automated MRR & churn summaries every Monday</div>
                </div>
                <input type="checkbox" checked={digestEnabled} onChange={(e) => setDigestEnabled(e.target.checked)} />
              </label>
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
`,
    }),
  },

  'nextjs-saas': {
    id: 'nextjs-saas',
    title: 'Next.js App',
    description: 'Full-stack Next.js 15 application with API routes, auth flows, and clean layout.',
    files: buildViteReactFiles({
      name: 'nexus-fullstack-starter',
      title: 'Nexus Cloud — Full-Stack Workspace',
      stylesCss: `
.nav-top { border-bottom: 1px solid var(--border); background: rgba(9, 9, 15, 0.86); backdrop-filter: blur(12px); position: sticky; top: 0; z-index: 20; }
.nav-inner { display: flex; align-items: center; justify-content: space-between; height: 64px; gap: 16px; }
.code-box { background: #07070c; border: 1px solid var(--border); border-radius: 12px; padding: 14px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 13px; color: #c7d2fe; overflow-x: auto; }
.modal-backdrop { position: fixed; inset: 0; background: rgba(0, 0, 0, 0.72); display: grid; place-items: center; padding: 20px; z-index: 40; }
`,
      appTsx: `import { useState } from 'react';
import { CheckCircle2, Code2, KeyRound, Layers, Plus, Server, ShieldCheck, X } from 'lucide-react';

interface ProjectItem {
  id: string;
  name: string;
  region: string;
  runtime: string;
  requestsPerMin: number;
}

const API_ROUTES = [
  {
    endpoint: '/api/health',
    method: 'GET',
    response: { status: 'operational', region: 'iad1', uptime: '99.98%', latencyMs: 18 },
  },
  {
    endpoint: '/api/projects',
    method: 'GET',
    response: { count: 3, workspace: 'nexus-prod', tier: 'Pro Team' },
  },
  {
    endpoint: '/api/billing/usage',
    method: 'POST',
    response: { computeUnits: 14280, remainingCredits: 85720, cycleEnd: '2026-04-30' },
  },
];

export default function App() {
  const [team, setTeam] = useState('Core Engineering');
  const [signedInUser, setSignedInUser] = useState<string | null>('Amina Tariq');
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [emailInput, setEmailInput] = useState('amina@nexuscloud.dev');
  const [activeRouteIdx, setActiveRouteIdx] = useState(0);
  const [newProjectName, setNewProjectName] = useState('');
  const [projects, setProjects] = useState<ProjectItem[]>([
    { id: 'prj_01', name: 'Customer Auth Gateway', region: 'us-east-1', runtime: 'Node 22 Edge', requestsPerMin: 1420 },
    { id: 'prj_02', name: 'Billing Webhook Worker', region: 'eu-central-1', runtime: 'Serverless', requestsPerMin: 615 },
    { id: 'prj_03', name: 'Realtime Sync API', region: 'ap-south-1', runtime: 'Node 22 Edge', requestsPerMin: 980 },
  ]);

  const activeRoute = API_ROUTES[activeRouteIdx];

  const handleCreateProject = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newProjectName.trim();
    if (!cleaned) return;
    setProjects((prev) => [
      {
        id: \`prj_0\${prev.length + 1}\`,
        name: cleaned,
        region: 'us-east-1',
        runtime: 'Edge SSR',
        requestsPerMin: 120,
      },
      ...prev,
    ]);
    setNewProjectName('');
  };

  return (
    <div>
      <header className="nav-top">
        <div className="container nav-inner">
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <div style={{ width: 32, height: 32, borderRadius: 9, background: '#ffffff', color: '#09090f', display: 'grid', placeItems: 'center', fontWeight: 800 }}>
              N
            </div>
            <span style={{ fontWeight: 700, fontSize: 16 }}>Nexus Cloud</span>
            <select
              className="input"
              style={{ width: 'auto', padding: '6px 12px', fontSize: 13 }}
              value={team}
              onChange={(e) => setTeam(e.target.value)}
            >
              <option>Core Engineering</option>
              <option>Growth Infrastructure</option>
              <option>Sandbox Labs</option>
            </select>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            {signedInUser ? (
              <button type="button" className="btn" onClick={() => setSignedInUser(null)}>
                <ShieldCheck size={15} color="#34d399" /> {signedInUser} (Sign out)
              </button>
            ) : (
              <button type="button" className="btn btn-primary" onClick={() => setAuthModalOpen(true)}>
                <KeyRound size={15} /> Sign In
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="container" style={{ paddingTop: 32, paddingBottom: 56 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'end', gap: 20, marginBottom: 28 }}>
          <div>
            <div style={{ fontSize: 13, color: '#818cf8', fontWeight: 600, marginBottom: 6 }}>App Router · Server Actions · API Playground</div>
            <h1 style={{ fontSize: 32, fontWeight: 700, letterSpacing: '-0.025em' }}>{team} Workspace</h1>
          </div>

          <form onSubmit={handleCreateProject} style={{ display: 'flex', gap: 10, width: 380, maxWidth: '100%' }}>
            <input
              className="input"
              value={newProjectName}
              onChange={(e) => setNewProjectName(e.target.value)}
              placeholder="New service name..."
            />
            <button type="submit" className="btn btn-primary">
              <Plus size={16} /> Deploy
            </button>
          </form>
        </div>

        <section className="grid-3" style={{ marginBottom: 28 }}>
          {projects.map((prj) => (
            <div key={prj.id} className="card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                <span style={{ fontSize: 12, color: 'var(--muted)' }}>{prj.id}</span>
                <span style={{ fontSize: 12, color: '#34d399', fontWeight: 600 }}>Healthy</span>
              </div>
              <h2 style={{ fontSize: 17, fontWeight: 600, marginBottom: 6 }}>{prj.name}</h2>
              <p style={{ fontSize: 13, color: 'var(--muted)' }}>
                {prj.region} · {prj.runtime}
              </p>
              <div style={{ marginTop: 16, paddingTop: 12, borderTop: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', fontSize: 13 }}>
                <span style={{ color: 'var(--muted)' }}>Throughput</span>
                <span style={{ fontWeight: 600 }}>{prj.requestsPerMin} req/min</span>
              </div>
            </div>
          ))}
        </section>

        <section className="grid-2">
          <div className="card">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 14 }}>
              <Server size={18} color="#818cf8" />
              <h2 style={{ fontSize: 17, fontWeight: 600 }}>API Route Playground</h2>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 16 }}>
              {API_ROUTES.map((route, index) => (
                <button
                  key={route.endpoint}
                  type="button"
                  onClick={() => setActiveRouteIdx(index)}
                  className="btn"
                  style={{
                    justifyContent: 'space-between',
                    borderColor: activeRouteIdx === index ? 'var(--accent)' : 'var(--border)',
                    background: activeRouteIdx === index ? 'var(--accent-soft)' : 'var(--bg)',
                  }}
                >
                  <span style={{ fontFamily: 'monospace' }}>{route.endpoint}</span>
                  <span style={{ fontSize: 12, color: '#818cf8' }}>{route.method}</span>
                </button>
              ))}
            </div>
            <div className="code-box">
              <pre>{JSON.stringify(activeRoute.response, null, 2)}</pre>
            </div>
          </div>

          <div className="card">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 14 }}>
              <Layers size={18} color="#34d399" />
              <h2 style={{ fontSize: 17, fontWeight: 600 }}>Full-Stack Architecture Checklist</h2>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {[
                { title: 'Session Middleware & Protected Routes', desc: 'Cookie-backed session verification before workspace mutations' },
                { title: 'Typed REST & JSON Endpoints', desc: 'Validated request payloads with structured HTTP status codes' },
                { title: 'Edge Caching & Revalidation', desc: 'Instant cache invalidation triggered after project deployment' },
              ].map((item) => (
                <div key={item.title} style={{ display: 'flex', gap: 10, padding: 12, borderRadius: 12, background: 'var(--bg)', border: '1px solid var(--border)' }}>
                  <CheckCircle2 size={18} color="#34d399" style={{ flexShrink: 0, marginTop: 2 }} />
                  <div>
                    <div style={{ fontSize: 14, fontWeight: 600 }}>{item.title}</div>
                    <div style={{ fontSize: 13, color: 'var(--muted)', marginTop: 2 }}>{item.desc}</div>
                  </div>
                </div>
              ))}
            </div>
            <div style={{ marginTop: 16, display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, color: 'var(--muted)' }}>
              <Code2 size={15} /> Ready for database, auth, and edge deployments
            </div>
          </div>
        </section>
      </main>

      {authModalOpen && (
        <div className="modal-backdrop">
          <div className="card" style={{ width: 420, maxWidth: '100%' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
              <h3 style={{ fontSize: 18, fontWeight: 700 }}>Sign in to Nexus Cloud</h3>
              <button type="button" className="btn" style={{ padding: 6 }} onClick={() => setAuthModalOpen(false)}>
                <X size={16} />
              </button>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setSignedInUser(emailInput.split('@')[0] || 'Developer');
                setAuthModalOpen(false);
              }}
              style={{ display: 'flex', flexDirection: 'column', gap: 12 }}
            >
              <input className="input" type="email" value={emailInput} onChange={(e) => setEmailInput(e.target.value)} required />
              <button type="submit" className="btn btn-primary">
                Continue with Workspace Email
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
`,
    }),
  },

  'todo-kanban': {
    id: 'todo-kanban',
    title: 'Todo App',
    description: 'Kanban & task manager with drag-ready columns, filters, and local persistence.',
    files: buildViteReactFiles({
      name: 'flowboard-kanban',
      title: 'FlowBoard — Kanban & Task Manager',
      stylesCss: `
.board { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 18px; align-items: start; }
.column { background: var(--surface); border: 1px solid var(--border); border-radius: 16px; padding: 16px; }
.task-card { background: var(--surface-alt); border: 1px solid var(--border); border-radius: 12px; padding: 14px; margin-bottom: 10px; }
.tag { font-size: 11px; font-weight: 700; padding: 3px 8px; border-radius: 6px; text-transform: uppercase; }
.tag.high { background: rgba(244, 63, 94, 0.16); color: #fb7185; }
.tag.medium { background: rgba(245, 158, 11, 0.16); color: #fbbf24; }
.tag.low { background: rgba(56, 189, 248, 0.16); color: #38bdf8; }
@media (max-width: 900px) { .board { grid-template-columns: 1fr; } }
`,
      appTsx: `import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ArrowRight, CheckSquare, Plus, Trash2 } from 'lucide-react';

type Status = 'todo' | 'progress' | 'done';
type Priority = 'high' | 'medium' | 'low';

interface TaskItem {
  id: string;
  title: string;
  tag: string;
  priority: Priority;
  status: Status;
}

const STORAGE_KEY = 'flowboard_tasks_v1';

const DEFAULT_TASKS: TaskItem[] = [
  { id: 't1', title: 'Finalize Q2 product roadmap slides', tag: 'Strategy', priority: 'high', status: 'todo' },
  { id: 't2', title: 'Audit mobile navigation accessibility', tag: 'Design', priority: 'medium', status: 'todo' },
  { id: 't3', title: 'Implement keyboard shortcuts for quick capture', tag: 'Frontend', priority: 'high', status: 'progress' },
  { id: 't4', title: 'Connect webhook retry metrics', tag: 'Backend', priority: 'low', status: 'progress' },
  { id: 't5', title: 'Publish release notes v2.4', tag: 'Ops', priority: 'low', status: 'done' },
];

const COLUMNS: { id: Status; label: string }[] = [
  { id: 'todo', label: 'To Do' },
  { id: 'progress', label: 'In Progress' },
  { id: 'done', label: 'Completed' },
];

export default function App() {
  const [tasks, setTasks] = useState<TaskItem[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      return saved ? (JSON.parse(saved) as TaskItem[]) : DEFAULT_TASKS;
    } catch {
      return DEFAULT_TASKS;
    }
  });
  const [title, setTitle] = useState('');
  const [priority, setPriority] = useState<Priority>('medium');
  const [filterPriority, setFilterPriority] = useState<Priority | 'all'>('all');

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(tasks));
    } catch {
      // Ignore storage quota errors
    }
  }, [tasks]);

  const visibleTasks = useMemo(() => {
    if (filterPriority === 'all') return tasks;
    return tasks.filter((item) => item.priority === filterPriority);
  }, [tasks, filterPriority]);

  const addTask = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = title.trim();
    if (!trimmed) return;
    setTasks((prev) => [
      { id: String(Date.now()), title: trimmed, tag: 'Sprint', priority, status: 'todo' },
      ...prev,
    ]);
    setTitle('');
  };

  const moveTask = (id: string, dir: -1 | 1) => {
    const order: Status[] = ['todo', 'progress', 'done'];
    setTasks((prev) =>
      prev.map((task) => {
        if (task.id !== id) return task;
        const idx = order.indexOf(task.status);
        const nextIdx = Math.max(0, Math.min(order.length - 1, idx + dir));
        return { ...task, status: order[nextIdx] };
      }),
    );
  };

  const removeTask = (id: string) => {
    setTasks((prev) => prev.filter((task) => task.id !== id));
  };

  return (
    <div className="container" style={{ paddingTop: 32, paddingBottom: 48 }}>
      <header style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 16, marginBottom: 24 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <div style={{ width: 38, height: 38, borderRadius: 11, background: 'var(--accent)', display: 'grid', placeItems: 'center' }}>
            <CheckSquare size={20} color="#ffffff" />
          </div>
          <div>
            <h1 style={{ fontSize: 24, fontWeight: 700 }}>FlowBoard Kanban</h1>
            <p style={{ fontSize: 13, color: 'var(--muted)' }}>{tasks.length} tasks synced to browser storage</p>
          </div>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {(['all', 'high', 'medium', 'low'] as const).map((level) => (
            <button
              key={level}
              type="button"
              className={\`btn \${filterPriority === level ? 'btn-primary' : ''}\`}
              style={{ padding: '7px 12px', fontSize: 13 }}
              onClick={() => setFilterPriority(level)}
            >
              {level === 'all' ? 'All Priorities' : \`\${level[0].toUpperCase()}\${level.slice(1)}\`}
            </button>
          ))}
        </div>
      </header>

      <form onSubmit={addTask} className="card" style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginBottom: 24, padding: 16 }}>
        <input
          className="input"
          style={{ flex: '1 1 260px' }}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Add a new deliverable..."
        />
        <select className="input" style={{ width: 150 }} value={priority} onChange={(e) => setPriority(e.target.value as Priority)}>
          <option value="high">High Priority</option>
          <option value="medium">Medium Priority</option>
          <option value="low">Low Priority</option>
        </select>
        <button type="submit" className="btn btn-primary">
          <Plus size={16} /> Add Task
        </button>
      </form>

      <section className="board">
        {COLUMNS.map((col) => {
          const items = visibleTasks.filter((t) => t.status === col.id);
          return (
            <div key={col.id} className="column">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
                <h2 style={{ fontSize: 15, fontWeight: 700 }}>{col.label}</h2>
                <span style={{ fontSize: 12, color: 'var(--muted)', fontWeight: 600 }}>{items.length}</span>
              </div>

              {items.length === 0 ? (
                <div style={{ fontSize: 13, color: 'var(--muted)', padding: '24px 8px', textAlign: 'center', border: '1px dashed var(--border)', borderRadius: 12 }}>
                  No cards in {col.label}
                </div>
              ) : (
                items.map((task) => (
                  <div key={task.id} className="task-card">
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                      <span className={\`tag \${task.priority}\`}>{task.priority}</span>
                      <span style={{ fontSize: 12, color: 'var(--muted)' }}>{task.tag}</span>
                    </div>
                    <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 12 }}>{task.title}</div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <button
                          type="button"
                          className="btn"
                          style={{ padding: '5px 8px' }}
                          disabled={task.status === 'todo'}
                          onClick={() => moveTask(task.id, -1)}
                          aria-label="Move left"
                        >
                          <ArrowLeft size={13} />
                        </button>
                        <button
                          type="button"
                          className="btn"
                          style={{ padding: '5px 8px' }}
                          disabled={task.status === 'done'}
                          onClick={() => moveTask(task.id, 1)}
                          aria-label="Move right"
                        >
                          <ArrowRight size={13} />
                        </button>
                      </div>
                      <button
                        type="button"
                        className="btn"
                        style={{ padding: '5px 8px', color: '#fb7185' }}
                        onClick={() => removeTask(task.id)}
                        aria-label="Delete task"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          );
        })}
      </section>
    </div>
  );
}
`,
    }),
  },

  'developer-portfolio': {
    id: 'developer-portfolio',
    title: 'Portfolio',
    description: 'Editorial developer portfolio with project showcases, skills matrix, and contact form.',
    files: buildViteReactFiles({
      name: 'soren-vale-portfolio',
      title: 'Zayd Malik — Staff Product Engineer',
      stylesCss: `
.header { border-bottom: 1px solid var(--border); position: sticky; top: 0; background: rgba(9, 9, 15, 0.88); backdrop-filter: blur(10px); z-index: 20; }
.project-thumb { height: 140px; border-radius: 12px; margin-bottom: 14px; border: 1px solid var(--border); display: flex; align-items: end; padding: 14px; font-weight: 700; font-size: 13px; }
`,
      appTsx: `import { useState } from 'react';
import { ArrowUpRight, CheckCircle2, Mail, Send } from 'lucide-react';

interface ProjectItem {
  id: string;
  title: string;
  category: 'Systems' | 'Interfaces' | 'Tooling';
  year: string;
  summary: string;
  impact: string;
  gradient: string;
}

const PROJECTS: ProjectItem[] = [
  {
    id: 'kestrel',
    title: 'Kestrel Query Engine',
    category: 'Systems',
    year: '2025',
    summary: 'Browser-native SQL analytics workspace processing 1M+ rows at 60fps via streaming workers.',
    impact: '4.2x faster cohort exports for 18k analysts',
    gradient: 'linear-gradient(135deg, rgba(99,102,241,0.34), rgba(16,185,129,0.18))',
  },
  {
    id: 'lumen-ui',
    title: 'Lumen Design System',
    category: 'Interfaces',
    year: '2025',
    summary: 'Accessible component library and token pipeline powering 14 enterprise web applications.',
    impact: 'Reduced UI regressions by 62% across squads',
    gradient: 'linear-gradient(135deg, rgba(236,72,153,0.28), rgba(99,102,241,0.2))',
  },
  {
    id: 'drift-cli',
    title: 'Drift Release CLI',
    category: 'Tooling',
    year: '2024',
    summary: 'Zero-config preview environment orchestrator with automated visual diff summaries.',
    impact: 'Saved 11 hours per engineer each month',
    gradient: 'linear-gradient(135deg, rgba(34,211,238,0.28), rgba(59,130,246,0.2))',
  },
  {
    id: 'atlas-pay',
    title: 'Atlas Checkout Flow',
    category: 'Interfaces',
    year: '2024',
    summary: 'Multi-currency subscription checkout engineered for sub-second interaction latency.',
    impact: '+9.4% paid conversion in European markets',
    gradient: 'linear-gradient(135deg, rgba(245,158,11,0.28), rgba(239,68,68,0.18))',
  },
];

export default function App() {
  const [filter, setFilter] = useState<'All' | ProjectItem['category']>('All');
  const [selected, setSelected] = useState<ProjectItem | null>(null);
  const [sent, setSent] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [brief, setBrief] = useState('');

  const filtered = filter === 'All' ? PROJECTS : PROJECTS.filter((p) => p.category === filter);

  return (
    <div>
      <header className="header">
        <div className="container" style={{ height: 64, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <span style={{ fontWeight: 700, fontSize: 16 }}>Zayd Malik</span>
          <nav style={{ display: 'flex', gap: 22, fontSize: 14, color: 'var(--muted)' }}>
            <a href="#work">Selected Work</a>
            <a href="#stack">Capabilities</a>
            <a href="#contact">Contact</a>
          </nav>
          <a href="#contact" className="btn btn-primary" style={{ padding: '8px 14px', fontSize: 13 }}>
            Book Intro Call
          </a>
        </div>
      </header>

      <main className="container" style={{ paddingTop: 56, paddingBottom: 72 }}>
        <section style={{ maxWidth: 760, marginBottom: 56 }}>
          <p style={{ fontSize: 13, fontWeight: 600, color: '#818cf8', marginBottom: 12 }}>Staff Frontend &amp; Systems Engineer · Remote / London</p>
          <h1 style={{ fontSize: 'clamp(2.1rem, 4.5vw, 3.4rem)', lineHeight: 1.08, letterSpacing: '-0.03em', fontWeight: 800, marginBottom: 18 }}>
            Designing resilient web software that feels instantaneous.
          </h1>
          <p style={{ fontSize: 17, color: 'var(--muted)', maxWidth: 620, marginBottom: 24 }}>
            I partner with product teams to ship high-craft design systems, real-time collaborative workspaces, and developer tooling.
          </p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
            <a href="#work" className="btn btn-primary">Explore Case Studies</a>
            <a href="#contact" className="btn"><Mail size={15} /> zayd@malik.studio</a>
          </div>
        </section>

        <section id="work" style={{ marginBottom: 56 }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginBottom: 20 }}>
            <h2 style={{ fontSize: 22, fontWeight: 700 }}>Selected Work</h2>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {(['All', 'Systems', 'Interfaces', 'Tooling'] as const).map((cat) => (
                <button
                  key={cat}
                  type="button"
                  className={\`btn \${filter === cat ? 'btn-primary' : ''}\`}
                  style={{ padding: '7px 13px', fontSize: 13 }}
                  onClick={() => setFilter(cat)}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>

          <div className="grid-2">
            {filtered.map((project) => (
              <article key={project.id} className="card">
                <div className="project-thumb" style={{ background: project.gradient }}>
                  <span>{project.category} · {project.year}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                  <h3 style={{ fontSize: 18, fontWeight: 700 }}>{project.title}</h3>
                  <button type="button" className="btn" style={{ padding: '6px 10px', fontSize: 12 }} onClick={() => setSelected(project)}>
                    Read Brief <ArrowUpRight size={13} />
                  </button>
                </div>
                <p style={{ fontSize: 14, color: 'var(--muted)', marginBottom: 10 }}>{project.summary}</p>
                <div style={{ fontSize: 13, fontWeight: 600, color: '#34d399' }}>{project.impact}</div>
              </article>
            ))}
          </div>
        </section>

        <section id="stack" className="grid-3" style={{ marginBottom: 56 }}>
          {[
            { num: '01', title: 'Interface Architecture', desc: 'React 18/19, TypeScript, accessible Radix primitives, and motion choreography.' },
            { num: '02', title: 'Performance Systems', desc: 'Virtualization, Web Workers, bundle diagnostics, and edge caching strategies.' },
            { num: '03', title: 'Product Engineering', desc: 'From initial customer discovery and Figma tokens to telemetry and rollout.' },
          ].map((item) => (
            <div key={item.num} className="card">
              <div style={{ fontSize: 12, color: '#818cf8', fontWeight: 700, marginBottom: 8 }}>{item.num}</div>
              <h3 style={{ fontSize: 17, fontWeight: 700, marginBottom: 6 }}>{item.title}</h3>
              <p style={{ fontSize: 14, color: 'var(--muted)' }}>{item.desc}</p>
            </div>
          ))}
        </section>

        <section id="contact" className="card" style={{ maxWidth: 680 }}>
          <h2 style={{ fontSize: 22, fontWeight: 700, marginBottom: 6 }}>Start a Conversation</h2>
          <p style={{ fontSize: 14, color: 'var(--muted)', marginBottom: 18 }}>Available for Q2 advisory and select product builds.</p>
          {sent ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: 16, borderRadius: 12, background: 'rgba(16, 185, 129, 0.12)', color: '#34d399' }}>
              <CheckCircle2 size={18} /> Inquiry received. Expect a response within one business day.
            </div>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setSent(true);
              }}
              style={{ display: 'flex', flexDirection: 'column', gap: 12 }}
            >
              <div className="grid-2">
                <input className="input" placeholder="Your name" value={name} onChange={(e) => setName(e.target.value)} required />
                <input className="input" type="email" placeholder="Email address" value={email} onChange={(e) => setEmail(e.target.value)} required />
              </div>
              <textarea className="input" rows={4} placeholder="Project timeline and scope..." value={brief} onChange={(e) => setBrief(e.target.value)} required />
              <button type="submit" className="btn btn-primary" style={{ alignSelf: 'flex-start' }}>
                <Send size={15} /> Send Inquiry
              </button>
            </form>
          )}
        </section>
      </main>

      {selected && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.75)', display: 'grid', placeItems: 'center', padding: 20, zIndex: 40 }}>
          <div className="card" style={{ width: 520, maxWidth: '100%' }}>
            <div style={{ fontSize: 12, color: '#818cf8', fontWeight: 700, marginBottom: 6 }}>{selected.category} · {selected.year}</div>
            <h3 style={{ fontSize: 22, fontWeight: 700, marginBottom: 10 }}>{selected.title}</h3>
            <p style={{ fontSize: 14, color: 'var(--muted)', marginBottom: 14 }}>{selected.summary}</p>
            <div style={{ padding: 14, borderRadius: 12, background: 'var(--bg)', border: '1px solid var(--border)', marginBottom: 18 }}>
              <div style={{ fontSize: 12, color: 'var(--muted)' }}>Measured Outcome</div>
              <div style={{ fontSize: 15, fontWeight: 700, color: '#34d399', marginTop: 4 }}>{selected.impact}</div>
            </div>
            <button type="button" className="btn btn-primary" onClick={() => setSelected(null)}>Close Case Study</button>
          </div>
        </div>
      )}
    </div>
  );
}
`,
    }),
  },

  'ai-chat-studio': {
    id: 'ai-chat-studio',
    title: 'AI Chat Studio',
    description: 'Multi-model AI prompt studio with Markdown rendering, prompt presets, and export.',
    files: buildViteReactFiles({
      name: 'promptcraft-ai-studio',
      title: 'PromptCraft — AI Chat Studio',
      stylesCss: `
.studio { display: grid; grid-template-columns: 260px 1fr; height: 100vh; }
.sidebar { background: #0d0e16; border-right: 1px solid var(--border); padding: 18px; display: flex; flex-direction: column; gap: 14px; }
.chat-main { display: flex; flex-direction: column; height: 100vh; }
.messages { flex: 1; overflow-y: auto; padding: 24px 28px; display: flex; flex-direction: column; gap: 16px; }
.msg { max-width: 780px; border-radius: 14px; padding: 14px 16px; border: 1px solid var(--border); }
.msg.user { align-self: flex-end; background: var(--accent-soft); border-color: rgba(99,102,241,0.35); }
.msg.assistant { align-self: flex-start; background: var(--surface); }
.code-snippet { margin-top: 10px; background: #07070c; border: 1px solid var(--border); border-radius: 10px; padding: 12px; font-family: monospace; font-size: 12.5px; overflow-x: auto; color: #c7d2fe; }
@media (max-width: 820px) { .studio { grid-template-columns: 1fr; height: auto; } }
`,
      appTsx: `import { useState } from 'react';
import { Copy, Cpu, Plus, Send, Sparkles } from 'lucide-react';

interface ChatMsg {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  code?: string;
}

const MODELS = ['Claude 3.7 Sonnet', 'GPT-4.1 Studio', 'Gemini 2.5 Pro', 'Qwen 2.5 Coder'];

const PRESETS = [
  'Draft a resilient TypeScript retry helper with exponential backoff',
  'Summarize technical debt priorities for a SaaS billing service',
  'Write an accessible React modal keyboard trap checklist',
];

export default function App() {
  const [model, setModel] = useState(MODELS[0]);
  const [input, setInput] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMsg[]>([
    {
      id: 'm1',
      role: 'assistant',
      text: 'PromptCraft Studio is ready. Pick a model or prompt preset, or send your engineering task below.',
      code: 'export async function healthCheck() {\\n  return { ok: true, latencyMs: 14 };\\n}',
    },
  ]);

  const sendPrompt = (customText?: string) => {
    const content = (customText ?? input).trim();
    if (!content) return;

    const userMsg: ChatMsg = { id: \`u-\${Date.now()}\`, role: 'user', text: content };
    const replyMsg: ChatMsg = {
      id: \`a-\${Date.now() + 1}\`,
      role: 'assistant',
      text: \`[\${model}] Structured implementation plan for "\${content}": validate inputs at the boundary, isolate state transitions cleanly, and cover edge cases with deterministic tests.\`,
      code: \`// Generated stub via \${model}\\nexport function executeTask(input: string) {\\n  return { task: input, status: 'verified' };\\n}\`,
    };

    setMessages((prev) => [...prev, userMsg, replyMsg]);
    if (!customText) setInput('');
  };

  const copyCode = async (id: string, code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1600);
    } catch {
      setCopiedId(id);
    }
  };

  return (
    <div className="studio">
      <aside className="sidebar">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700 }}>
            <Cpu size={18} color="#818cf8" /> PromptCraft
          </div>
          <button
            type="button"
            className="btn"
            style={{ padding: '6px 10px', fontSize: 12 }}
            onClick={() => setMessages(messages.slice(0, 1))}
          >
            <Plus size={14} /> New
          </button>
        </div>

        <div>
          <div style={{ fontSize: 12, color: 'var(--muted)', marginBottom: 8 }}>Prompt Presets</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                className="btn"
                style={{ justifyContent: 'flex-start', textAlign: 'left', whiteSpace: 'normal', fontSize: 12.5, padding: '10px 12px' }}
                onClick={() => sendPrompt(preset)}
              >
                {preset}
              </button>
            ))}
          </div>
        </div>
      </aside>

      <section className="chat-main">
        <header style={{ borderBottom: '1px solid var(--border)', padding: '14px 24px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14, fontWeight: 600 }}>
            <Sparkles size={16} color="#818cf8" /> Multi-Model Prompt Session
          </div>
          <select className="input" style={{ width: 'auto', padding: '7px 12px' }} value={model} onChange={(e) => setModel(e.target.value)}>
            {MODELS.map((m) => (
              <option key={m} value={m}>{m}</option>
            ))}
          </select>
        </header>

        <div className="messages">
          {messages.map((msg) => (
            <div key={msg.id} className={\`msg \${msg.role}\`}>
              <div style={{ fontSize: 12, color: 'var(--muted)', fontWeight: 600, marginBottom: 6 }}>
                {msg.role === 'user' ? 'You' : model}
              </div>
              <div style={{ fontSize: 14 }}>{msg.text}</div>
              {msg.code && (
                <div className="code-snippet">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8, color: 'var(--muted)' }}>
                    <span>typescript</span>
                    <button type="button" className="btn" style={{ padding: '4px 8px', fontSize: 11 }} onClick={() => void copyCode(msg.id, msg.code!)}>
                      <Copy size={12} /> {copiedId === msg.id ? 'Copied' : 'Copy'}
                    </button>
                  </div>
                  <pre>{msg.code}</pre>
                </div>
              )}
            </div>
          ))}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            sendPrompt();
          }}
          style={{ borderTop: '1px solid var(--border)', padding: '16px 24px', display: 'flex', gap: 10 }}
        >
          <input
            className="input"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={\`Message \${model}...\`}
          />
          <button type="submit" className="btn btn-primary">
            <Send size={15} /> Run
          </button>
        </form>
      </section>
    </div>
  );
}
`,
    }),
  },

  'ecommerce-storefront': {
    id: 'ecommerce-storefront',
    title: 'Storefront UI',
    description: 'Modern product catalog with live search, category filters, cart drawer, and checkout.',
    files: buildViteReactFiles({
      name: 'verve-minimal-store',
      title: 'Verve Objects — Modern Hardware Store',
      stylesCss: `
.product-art { height: 150px; border-radius: 12px; border: 1px solid var(--border); display: grid; place-items: center; margin-bottom: 14px; font-weight: 700; font-size: 13px; color: #e2e8f0; }
.drawer { position: fixed; top: 0; right: 0; bottom: 0; width: min(400px, 100vw); background: #0f1019; border-left: 1px solid var(--border); padding: 22px; display: flex; flex-direction: column; justify-content: space-between; z-index: 40; }
`,
      appTsx: `import { useMemo, useState } from 'react';
import { CheckCircle2, Minus, Plus, Search, ShoppingBag, Trash2, X } from 'lucide-react';

interface Product {
  id: string;
  name: string;
  category: 'Audio' | 'Desk' | 'Lighting';
  price: number;
  summary: string;
  tint: string;
}

const CATALOG: Product[] = [
  { id: 'p1', name: 'Monolith Wireless Speaker', category: 'Audio', price: 249, summary: 'Machined aluminum enclosure with balanced studio acoustics.', tint: 'linear-gradient(135deg, rgba(99,102,241,0.35), rgba(30,41,59,0.8))' },
  { id: 'p2', name: 'Arc Task Lamp', category: 'Lighting', price: 165, summary: 'Stepless warm-to-daylight CRI 97 optical desk bar.', tint: 'linear-gradient(135deg, rgba(245,158,11,0.32), rgba(30,41,59,0.8))' },
  { id: 'p3', name: 'Tactile 75 Mechanical Board', category: 'Desk', price: 195, summary: 'Gasket-mounted anodized frame with hot-swap switches.', tint: 'linear-gradient(135deg, rgba(16,185,129,0.32), rgba(30,41,59,0.8))' },
  { id: 'p4', name: 'Field Studio Headphones', category: 'Audio', price: 320, summary: 'Planar magnetic drivers with memory-foam ear cushions.', tint: 'linear-gradient(135deg, rgba(236,72,153,0.28), rgba(30,41,59,0.8))' },
  { id: 'p5', name: 'Valet Merino Desk Mat', category: 'Desk', price: 78, summary: 'Acoustic wool felt paired with full-grain leather edge.', tint: 'linear-gradient(135deg, rgba(56,189,248,0.28), rgba(30,41,59,0.8))' },
  { id: 'p6', name: 'Halo Ambient Sconce', category: 'Lighting', price: 140, summary: 'Diffused frosted glass glow with magnetic dim wheel.', tint: 'linear-gradient(135deg, rgba(168,85,247,0.3), rgba(30,41,59,0.8))' },
];

export default function App() {
  const [category, setCategory] = useState<'All' | Product['category']>('All');
  const [search, setSearch] = useState('');
  const [cart, setCart] = useState<Record<string, number>>({ p1: 1 });
  const [cartOpen, setCartOpen] = useState(false);
  const [ordered, setOrdered] = useState(false);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return CATALOG.filter((item) => {
      const catOk = category === 'All' || item.category === category;
      const queryOk = !q || item.name.toLowerCase().includes(q) || item.summary.toLowerCase().includes(q);
      return catOk && queryOk;
    });
  }, [category, search]);

  const cartLines = Object.entries(cart)
    .map(([id, qty]) => ({ product: CATALOG.find((p) => p.id === id)!, qty }))
    .filter((line) => line.product && line.qty > 0);

  const subtotal = cartLines.reduce((sum, line) => sum + line.product.price * line.qty, 0);
  const totalCount = cartLines.reduce((sum, line) => sum + line.qty, 0);

  const updateQty = (id: string, delta: number) => {
    setOrdered(false);
    setCart((prev) => {
      const nextQty = (prev[id] || 0) + delta;
      if (nextQty <= 0) {
        const copy = { ...prev };
        delete copy[id];
        return copy;
      }
      return { ...prev, [id]: nextQty };
    });
  };

  return (
    <div>
      <header style={{ borderBottom: '1px solid var(--border)', position: 'sticky', top: 0, background: 'rgba(9, 9, 15, 0.9)', backdropFilter: 'blur(12px)', zIndex: 20 }}>
        <div className="container" style={{ height: 66, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16 }}>
          <span style={{ fontSize: 18, fontWeight: 800, letterSpacing: '-0.02em' }}>VERVE OBJECTS</span>
          <div style={{ position: 'relative', width: 280, maxWidth: '45vw' }}>
            <Search size={15} style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)', color: 'var(--muted)' }} />
            <input className="input" style={{ paddingLeft: 36 }} placeholder="Search hardware..." value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <button type="button" className="btn btn-primary" onClick={() => setCartOpen(true)}>
            <ShoppingBag size={16} /> Bag ({totalCount})
          </button>
        </div>
      </header>

      <main className="container" style={{ paddingTop: 36, paddingBottom: 56 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 16, marginBottom: 24 }}>
          <div>
            <h1 style={{ fontSize: 28, fontWeight: 700 }}>Studio Hardware Collection</h1>
            <p style={{ fontSize: 14, color: 'var(--muted)' }}>Precision desk instruments shipped globally in 48 hours.</p>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {(['All', 'Audio', 'Desk', 'Lighting'] as const).map((cat) => (
              <button key={cat} type="button" className={\`btn \${category === cat ? 'btn-primary' : ''}\`} onClick={() => setCategory(cat)}>
                {cat}
              </button>
            ))}
          </div>
        </div>

        <section className="grid-3">
          {visible.map((product) => (
            <article key={product.id} className="card">
              <div className="product-art" style={{ background: product.tint }}>
                {product.category}
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 12 }}>
                <h2 style={{ fontSize: 17, fontWeight: 700 }}>{product.name}</h2>
                <span style={{ fontSize: 16, fontWeight: 700 }}>\${product.price}</span>
              </div>
              <p style={{ fontSize: 13.5, color: 'var(--muted)', margin: '8px 0 16px' }}>{product.summary}</p>
              <button
                type="button"
                className="btn btn-primary"
                style={{ width: '100%' }}
                onClick={() => {
                  updateQty(product.id, 1);
                  setCartOpen(true);
                }}
              >
                Add to Bag
              </button>
            </article>
          ))}
        </section>
      </main>

      {cartOpen && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.65)', zIndex: 35 }}>
          <aside className="drawer">
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 18 }}>
                <h2 style={{ fontSize: 19, fontWeight: 700 }}>Your Bag ({totalCount})</h2>
                <button type="button" className="btn" style={{ padding: 6 }} onClick={() => setCartOpen(false)}>
                  <X size={16} />
                </button>
              </div>

              {ordered ? (
                <div style={{ padding: 16, borderRadius: 12, background: 'rgba(16, 185, 129, 0.14)', color: '#34d399', display: 'flex', gap: 10 }}>
                  <CheckCircle2 size={20} style={{ flexShrink: 0 }} />
                  <div>
                    <div style={{ fontWeight: 700 }}>Order Confirmed</div>
                    <div style={{ fontSize: 13 }}>Dispatch confirmation sent for your studio hardware.</div>
                  </div>
                </div>
              ) : cartLines.length === 0 ? (
                <p style={{ color: 'var(--muted)', fontSize: 14 }}>Your bag is currently empty.</p>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  {cartLines.map(({ product, qty }) => (
                    <div key={product.id} className="card" style={{ padding: 14 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
                        <strong style={{ fontSize: 14 }}>{product.name}</strong>
                        <span>\${product.price * qty}</span>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <button type="button" className="btn" style={{ padding: '4px 8px' }} onClick={() => updateQty(product.id, -1)}>
                            <Minus size={13} />
                          </button>
                          <span style={{ fontSize: 13, fontWeight: 600 }}>{qty}</span>
                          <button type="button" className="btn" style={{ padding: '4px 8px' }} onClick={() => updateQty(product.id, 1)}>
                            <Plus size={13} />
                          </button>
                        </div>
                        <button type="button" className="btn" style={{ padding: '4px 8px', color: '#fb7185' }} onClick={() => updateQty(product.id, -qty)}>
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {cartLines.length > 0 && !ordered && (
              <div style={{ borderTop: '1px solid var(--border)', paddingTop: 16 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 16, fontWeight: 700, marginBottom: 14 }}>
                  <span>Subtotal</span>
                  <span>\${subtotal}</span>
                </div>
                <button
                  type="button"
                  className="btn btn-primary"
                  style={{ width: '100%' }}
                  onClick={() => {
                    setCart({});
                    setOrdered(true);
                  }}
                >
                  Complete Checkout
                </button>
              </div>
            )}
          </aside>
        </div>
      )}
    </div>
  );
}
`,
    }),
  },
};
