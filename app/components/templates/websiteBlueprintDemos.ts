import { buildViteReactFiles, type BlueprintProjectSpec } from './blueprintShared';

export const WEBSITE_BLUEPRINT_DEMOS: Record<string, BlueprintProjectSpec> = {
  'saas-landing': {
    id: 'saas-landing',
    title: 'SaaS Landing Page',
    description: 'High-converting SaaS website with hero showcase, feature grid, pricing tiers, FAQ, and waitlist CTA.',
    files: buildViteReactFiles({
      name: 'relayflow-saas-site',
      title: 'RelayFlow — Modern Workflow Automation',
      stylesCss: `
.nav-bar { border-bottom: 1px solid var(--border); position: sticky; top: 0; background: rgba(9, 9, 15, 0.9); backdrop-filter: blur(12px); z-index: 20; }
.nav-inner { height: 66px; display: flex; align-items: center; justify-content: space-between; gap: 16px; }
.hero { padding: 72px 0 48px; }
.faq-item { border-bottom: 1px solid var(--border); padding: 14px 0; }
`,
      appTsx: `import { useState } from 'react';
import { ArrowRight, Check, ChevronDown, Layers, Shield, Zap } from 'lucide-react';

const FEATURES = [
  {
    id: 'orchestrate',
    title: 'Visual Workflow Engine',
    headline: 'Map approvals, webhooks, and SLA escalations in one canvas.',
    points: ['Sub-50ms edge event execution', 'Versioned rollbacks on every publish', 'Deterministic replay for failed runs'],
  },
  {
    id: 'observe',
    title: 'Live Execution Traces',
    headline: 'Inspect every payload transformation without digging through logs.',
    points: ['Step-level timing breakdown', 'Automated anomaly alerting to Slack', 'SOC2-ready immutable audit trail'],
  },
  {
    id: 'govern',
    title: 'Enterprise Guardrails',
    headline: 'Role-based approvals and secret rotation built in from day one.',
    points: ['SSO & SCIM directory sync', 'Environment-scoped API tokens', 'Zero-downtime blue/green releases'],
  },
];

const FAQS = [
  { q: 'How quickly can engineering teams migrate existing webhooks?', a: 'Import OpenAPI specs or webhook endpoints in under five minutes using our guided CLI importer.' },
  { q: 'Do annual plans include dedicated onboarding?', a: 'Yes, Growth and Enterprise annual agreements include a dedicated solutions engineer and migration SLA.' },
  { q: 'Can we self-host workers inside our own VPC?', a: 'Hybrid runner agents allow execution inside AWS, GCP, or on-prem clusters with zero inbound firewall ports.' },
];

export default function App() {
  const [activeFeature, setActiveFeature] = useState(0);
  const [annual, setAnnual] = useState(true);
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [email, setEmail] = useState('');
  const [joined, setJoined] = useState(false);

  const feature = FEATURES[activeFeature];

  return (
    <div>
      <header className="nav-bar">
        <div className="container nav-inner">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, fontWeight: 800, fontSize: 17 }}>
            <Zap size={18} color="#818cf8" /> RelayFlow
          </div>
          <nav style={{ display: 'flex', gap: 24, fontSize: 14, color: 'var(--muted)' }}>
            <a href="#features">Platform</a>
            <a href="#pricing">Pricing</a>
            <a href="#faq">FAQ</a>
          </nav>
          <a href="#waitlist" className="btn btn-primary" style={{ padding: '8px 15px', fontSize: 13 }}>Start Free Trial</a>
        </div>
      </header>

      <main className="container">
        <section className="hero">
          <div style={{ maxWidth: 740 }}>
            <p style={{ fontSize: 13, fontWeight: 700, color: '#818cf8', letterSpacing: '0.04em', textTransform: 'uppercase', marginBottom: 12 }}>
              Operations Automation for Modern Teams
            </p>
            <h1 style={{ fontSize: 'clamp(2.3rem, 5vw, 3.8rem)', fontWeight: 800, lineHeight: 1.06, letterSpacing: '-0.03em', marginBottom: 18 }}>
              Ship reliable background workflows in minutes, not sprints.
            </h1>
            <p style={{ fontSize: 18, color: 'var(--muted)', maxWidth: 600, marginBottom: 28 }}>
              RelayFlow turns brittle cron jobs and webhook glue code into observable pipelines trusted by 2,400+ product teams.
            </p>
            <form
              id="waitlist"
              onSubmit={(e) => {
                e.preventDefault();
                if (email.trim()) setJoined(true);
              }}
              style={{ display: 'flex', flexWrap: 'wrap', gap: 10, maxWidth: 460 }}
            >
              {joined ? (
                <div style={{ padding: '12px 16px', borderRadius: 10, background: 'rgba(16,185,129,0.14)', color: '#34d399', fontSize: 14, fontWeight: 600 }}>
                  Workspace invite reserved for {email}. Check your inbox shortly.
                </div>
              ) : (
                <>
                  <input className="input" style={{ flex: '1 1 220px' }} type="email" placeholder="Work email address..." value={email} onChange={(e) => setEmail(e.target.value)} required />
                  <button type="submit" className="btn btn-primary">
                    Get Early Access <ArrowRight size={15} />
                  </button>
                </>
              )}
            </form>
          </div>
        </section>

        <section id="features" style={{ paddingBottom: 64 }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginBottom: 20 }}>
            {FEATURES.map((item, idx) => (
              <button
                key={item.id}
                type="button"
                className={\`btn \${activeFeature === idx ? 'btn-primary' : ''}\`}
                onClick={() => setActiveFeature(idx)}
              >
                {item.title}
              </button>
            ))}
          </div>

          <div className="card grid-2" style={{ alignItems: 'center' }}>
            <div>
              <h2 style={{ fontSize: 24, fontWeight: 700, marginBottom: 12 }}>{feature.headline}</h2>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {feature.points.map((pt) => (
                  <div key={pt} style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 14.5 }}>
                    <Check size={16} color="#34d399" /> {pt}
                  </div>
                ))}
              </div>
            </div>
            <div style={{ background: 'var(--bg)', border: '1px solid var(--border)', borderRadius: 14, padding: 20 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: 'var(--muted)', marginBottom: 12 }}>
                <span>pipeline.run · production</span>
                <span style={{ color: '#34d399', fontWeight: 600 }}>99.99% SLA</span>
              </div>
              <div style={{ display: 'grid', gap: 10 }}>
                <div style={{ padding: 12, borderRadius: 10, background: 'var(--surface)', display: 'flex', alignItems: 'center', gap: 10, fontSize: 13 }}>
                  <Layers size={15} color="#818cf8" /> Trigger: invoice.paid · 14ms
                </div>
                <div style={{ padding: 12, borderRadius: 10, background: 'var(--surface)', display: 'flex', alignItems: 'center', gap: 10, fontSize: 13 }}>
                  <Shield size={15} color="#34d399" /> Verify Signature &amp; Enrich CRM · 22ms
                </div>
              </div>
            </div>
          </div>
        </section>

        <section id="pricing" style={{ paddingBottom: 64 }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 16, marginBottom: 24 }}>
            <div>
              <h2 style={{ fontSize: 28, fontWeight: 700 }}>Transparent Pricing</h2>
              <p style={{ fontSize: 14, color: 'var(--muted)' }}>Scale cleanly from side project to enterprise operations.</p>
            </div>
            <div style={{ display: 'inline-flex', gap: 6, background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 10, padding: 4 }}>
              <button type="button" className={\`btn \${!annual ? 'btn-primary' : ''}\`} style={{ padding: '6px 12px' }} onClick={() => setAnnual(false)}>Monthly</button>
              <button type="button" className={\`btn \${annual ? 'btn-primary' : ''}\`} style={{ padding: '6px 12px' }} onClick={() => setAnnual(true)}>Annual (Save 20%)</button>
            </div>
          </div>

          <div className="grid-3">
            {[
              { name: 'Starter', monthly: 0, annual: 0, desc: 'Up to 10k workflow runs/mo and 3 team seats.' },
              { name: 'Growth', monthly: 49, annual: 39, desc: '500k runs/mo, live traces, and Slack alerting.', highlight: true },
              { name: 'Enterprise', monthly: 199, annual: 159, desc: 'VPC runners, SAML SSO, and 99.99% uptime SLA.' },
            ].map((tier) => (
              <div key={tier.name} className="card" style={{ borderColor: tier.highlight ? 'var(--accent)' : 'var(--border)' }}>
                <div style={{ fontSize: 15, fontWeight: 700 }}>{tier.name}</div>
                <div style={{ fontSize: 34, fontWeight: 800, margin: '10px 0' }}>
                  \${annual ? tier.annual : tier.monthly}
                  <span style={{ fontSize: 14, fontWeight: 500, color: 'var(--muted)' }}>/mo</span>
                </div>
                <p style={{ fontSize: 14, color: 'var(--muted)', marginBottom: 18 }}>{tier.desc}</p>
                <a href="#waitlist" className={\`btn \${tier.highlight ? 'btn-primary' : ''}\`} style={{ width: '100%' }}>Choose {tier.name}</a>
              </div>
            ))}
          </div>
        </section>

        <section id="faq" className="card" style={{ marginBottom: 64 }}>
          <h2 style={{ fontSize: 22, fontWeight: 700, marginBottom: 10 }}>Frequently Asked Questions</h2>
          {FAQS.map((item, idx) => (
            <div key={item.q} className="faq-item">
              <button
                type="button"
                onClick={() => setOpenFaq(openFaq === idx ? null : idx)}
                style={{ width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: 'transparent', border: 0, textAlign: 'left', fontWeight: 600, fontSize: 15, cursor: 'pointer' }}
              >
                {item.q}
                <ChevronDown size={16} />
              </button>
              {openFaq === idx && <p style={{ fontSize: 14, color: 'var(--muted)', marginTop: 8 }}>{item.a}</p>}
            </div>
          ))}
        </section>
      </main>
    </div>
  );
}
`,
    }),
  },

  'agency-showcase': {
    id: 'agency-showcase',
    title: 'Digital Agency',
    description: 'Agency website featuring case studies, service capabilities, team bios, and client inquiry form.',
    files: buildViteReactFiles({
      name: 'atelier-north-agency',
      title: 'Atelier North — Digital Product Studio',
      stylesCss: `
.nav-bar { border-bottom: 1px solid var(--border); position: sticky; top: 0; background: rgba(9, 9, 15, 0.9); backdrop-filter: blur(12px); z-index: 20; }
`,
      appTsx: `import { useState } from 'react';
import { ArrowUpRight, CheckCircle2, Send } from 'lucide-react';

const CASES = [
  { id: 'c1', client: 'Finora Bank', sector: 'Fintech', title: 'Rebuilding treasury onboarding for 40k SMB CFOs', metric: '+38% activation', color: 'linear-gradient(135deg, rgba(99,102,241,0.35), rgba(15,23,42,0.9))' },
  { id: 'c2', client: 'Velo Freight', sector: 'Logistics', title: 'Live dispatch command portal across 12 European ports', metric: '2.4s faster triage', color: 'linear-gradient(135deg, rgba(34,211,238,0.3), rgba(15,23,42,0.9))' },
  { id: 'c3', client: 'Kora Botanics', sector: 'Commerce', title: 'Editorial headless storefront & subscription engine', metric: '+27% repeat AOV', color: 'linear-gradient(135deg, rgba(16,185,129,0.3), rgba(15,23,42,0.9))' },
];

export default function App() {
  const [sectorFilter, setSectorFilter] = useState('All');
  const [selectedCase, setSelectedCase] = useState<(typeof CASES)[number] | null>(null);
  const [submitted, setSubmitted] = useState(false);

  const visible = sectorFilter === 'All' ? CASES : CASES.filter((c) => c.sector === sectorFilter);

  return (
    <div>
      <header className="nav-bar">
        <div className="container" style={{ height: 66, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <span style={{ fontWeight: 800, letterSpacing: '-0.02em', fontSize: 17 }}>ATELIER NORTH</span>
          <nav style={{ display: 'flex', gap: 22, fontSize: 14, color: 'var(--muted)' }}>
            <a href="#cases">Work</a>
            <a href="#services">Services</a>
            <a href="#inquiry">Start Project</a>
          </nav>
          <a href="#inquiry" className="btn btn-primary" style={{ padding: '8px 14px', fontSize: 13 }}>Request Scope</a>
        </div>
      </header>

      <main className="container" style={{ paddingTop: 64, paddingBottom: 72 }}>
        <section style={{ maxWidth: 780, marginBottom: 60 }}>
          <p style={{ fontSize: 13, color: '#818cf8', fontWeight: 700, marginBottom: 10 }}>Brand · Product Design · Full-Stack Engineering</p>
          <h1 style={{ fontSize: 'clamp(2.3rem, 5vw, 3.7rem)', fontWeight: 800, lineHeight: 1.07, letterSpacing: '-0.03em', marginBottom: 18 }}>
            We partner with ambitious founders to craft flagship digital products.
          </h1>
          <div className="grid-3" style={{ marginTop: 32 }}>
            {[
              { value: '64+', label: 'Products launched since 2019' },
              { value: '$420M', label: 'Client Series A–C follow-on raised' },
              { value: '14 wks', label: 'Average concept-to-production' },
            ].map((stat) => (
              <div key={stat.label} className="card">
                <div style={{ fontSize: 28, fontWeight: 800 }}>{stat.value}</div>
                <div style={{ fontSize: 13, color: 'var(--muted)', marginTop: 4 }}>{stat.label}</div>
              </div>
            ))}
          </div>
        </section>

        <section id="cases" style={{ marginBottom: 60 }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginBottom: 20 }}>
            <h2 style={{ fontSize: 24, fontWeight: 700 }}>Featured Case Studies</h2>
            <div style={{ display: 'flex', gap: 8 }}>
              {['All', 'Fintech', 'Logistics', 'Commerce'].map((sector) => (
                <button key={sector} type="button" className={\`btn \${sectorFilter === sector ? 'btn-primary' : ''}\`} onClick={() => setSectorFilter(sector)}>
                  {sector}
                </button>
              ))}
            </div>
          </div>

          <div className="grid-3">
            {visible.map((item) => (
              <article key={item.id} className="card">
                <div style={{ height: 130, borderRadius: 12, background: item.color, padding: 14, display: 'flex', alignItems: 'end', justifyContent: 'space-between', marginBottom: 14 }}>
                  <span style={{ fontSize: 12, fontWeight: 700 }}>{item.client}</span>
                  <span style={{ fontSize: 12, color: '#34d399', fontWeight: 700 }}>{item.metric}</span>
                </div>
                <div style={{ fontSize: 12, color: 'var(--muted)', marginBottom: 6 }}>{item.sector}</div>
                <h3 style={{ fontSize: 17, fontWeight: 700, marginBottom: 14 }}>{item.title}</h3>
                <button type="button" className="btn" style={{ width: '100%' }} onClick={() => setSelectedCase(item)}>
                  View Outcome <ArrowUpRight size={14} />
                </button>
              </article>
            ))}
          </div>
        </section>

        <section id="services" className="grid-3" style={{ marginBottom: 60 }}>
          {[
            { num: '01.', title: 'Product Strategy & UX', desc: 'Customer interviews, information architecture, and rapid interactive prototypes.' },
            { num: '02.', title: 'Design Systems & Brand', desc: 'Typographic identity, multi-brand tokens, and production Figma component kits.' },
            { num: '03.', title: 'Production Engineering', desc: 'Type-safe React, Next.js, and edge APIs built for speed and accessibility.' },
          ].map((svc) => (
            <div key={svc.num} className="card">
              <div style={{ fontSize: 13, fontWeight: 800, color: '#818cf8', marginBottom: 8 }}>{svc.num}</div>
              <h3 style={{ fontSize: 18, fontWeight: 700, marginBottom: 8 }}>{svc.title}</h3>
              <p style={{ fontSize: 14, color: 'var(--muted)' }}>{svc.desc}</p>
            </div>
          ))}
        </section>

        <section id="inquiry" className="card" style={{ maxWidth: 680 }}>
          <h2 style={{ fontSize: 22, fontWeight: 700, marginBottom: 8 }}>Tell us about your roadmap</h2>
          {submitted ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: 14, borderRadius: 10, background: 'rgba(16,185,129,0.14)', color: '#34d399' }}>
              <CheckCircle2 size={18} /> Brief received. Our managing partner will reply within 24 hours.
            </div>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setSubmitted(true);
              }}
              style={{ display: 'grid', gap: 12 }}
            >
              <div className="grid-2">
                <input className="input" placeholder="Full name" required />
                <input className="input" type="email" placeholder="Company email" required />
              </div>
              <textarea className="input" rows={4} placeholder="Target launch window & deliverables..." required />
              <button type="submit" className="btn btn-primary" style={{ justifySelf: 'start' }}>
                <Send size={15} /> Submit Brief
              </button>
            </form>
          )}
        </section>
      </main>

      {selectedCase && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.75)', display: 'grid', placeItems: 'center', padding: 20, zIndex: 40 }}>
          <div className="card" style={{ width: 480, maxWidth: '100%' }}>
            <div style={{ fontSize: 12, color: '#818cf8', fontWeight: 700 }}>{selectedCase.client} · {selectedCase.sector}</div>
            <h3 style={{ fontSize: 20, fontWeight: 700, margin: '8px 0' }}>{selectedCase.title}</h3>
            <p style={{ fontSize: 14, color: 'var(--muted)', marginBottom: 16 }}>
              Delivered end-to-end discovery, component system, and production release achieving {selectedCase.metric}.
            </p>
            <button type="button" className="btn btn-primary" onClick={() => setSelectedCase(null)}>Close</button>
          </div>
        </div>
      )}
    </div>
  );
}
`,
    }),
  },

  'restaurant-bistro': {
    id: 'restaurant-bistro',
    title: 'Restaurant & Cafe',
    description: 'Warm dining website with categorized food menu, chef specials, hours, and table reservation modal.',
    files: buildViteReactFiles({
      name: 'osteria-sol-bistro',
      title: 'Osteria Sol — Wood-Fired Kitchen & Coffee Bar',
      stylesCss: `
:root { --accent: #d97706; --accent-soft: rgba(217, 119, 6, 0.16); }
.nav-bar { border-bottom: 1px solid var(--border); position: sticky; top: 0; background: rgba(9, 9, 15, 0.9); backdrop-filter: blur(12px); z-index: 20; }
`,
      appTsx: `import { useState } from 'react';
import { Calendar, CheckCircle2, Clock, MapPin, UtensilsCrossed } from 'lucide-react';

const MENU_ITEMS = [
  { id: 'm1', cat: 'Starters', name: 'Charred Focaccia & Whipped Ricotta', price: '$14', note: 'Wildflower honey · sea salt' },
  { id: 'm2', cat: 'Starters', name: 'Heirloom Burrata & Roasted Figs', price: '$18', note: 'Aged balsamic · pistachio' },
  { id: 'm3', cat: 'Mains', name: 'Wood-Fired Saffron Tagliolini', price: '$29', note: 'Sweet prawns · lemon zest' },
  { id: 'm4', cat: 'Mains', name: 'Herb-Crusted Branzino', price: '$34', note: 'Fennel salad · caper butter' },
  { id: 'm5', cat: 'Desserts', name: 'Espresso Tiramisu', price: '$13', note: 'Dark cacao · mascarpone' },
  { id: 'm6', cat: 'Drinks', name: 'Blood Orange Botanical Spritz', price: '$15', note: 'Zero-proof option available' },
];

export default function App() {
  const [cat, setCat] = useState('All');
  const [modalOpen, setModalOpen] = useState(false);
  const [reserved, setReserved] = useState(false);
  const [guests, setGuests] = useState('2 Guests');
  const [time, setTime] = useState('7:30 PM');

  const items = cat === 'All' ? MENU_ITEMS : MENU_ITEMS.filter((item) => item.cat === cat);

  return (
    <div>
      <header className="nav-bar">
        <div className="container" style={{ height: 66, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, fontWeight: 800, fontSize: 17 }}>
            <UtensilsCrossed size={18} color="#f59e0b" /> OSTERIA SOL
          </div>
          <nav style={{ display: 'flex', gap: 22, fontSize: 14, color: 'var(--muted)' }}>
            <a href="#menu">Menu</a>
            <a href="#hours">Hours &amp; Location</a>
          </nav>
          <button type="button" className="btn btn-primary" onClick={() => { setReserved(false); setModalOpen(true); }}>
            Reserve Table
          </button>
        </div>
      </header>

      <main className="container" style={{ paddingTop: 64, paddingBottom: 72 }}>
        <section style={{ maxWidth: 740, marginBottom: 56 }}>
          <p style={{ fontSize: 13, fontWeight: 700, color: '#fbbf24', marginBottom: 10 }}>Seasonal Mediterranean · Hearth &amp; Espresso</p>
          <h1 style={{ fontSize: 'clamp(2.3rem, 5vw, 3.6rem)', fontWeight: 800, lineHeight: 1.07, marginBottom: 16 }}>
            Hand-rolled pasta, wood-fired coastal plates, and small-lot roasts.
          </h1>
          <p style={{ fontSize: 17, color: 'var(--muted)', marginBottom: 24 }}>
            Open daily from morning espresso service through late candlelit dinner in Downtown Arts District.
          </p>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
            <button type="button" className="btn btn-primary" onClick={() => { setReserved(false); setModalOpen(true); }}>Book Dinner Table</button>
            <a href="#menu" className="btn">Explore Today&apos;s Menu</a>
          </div>
        </section>

        <section id="menu" style={{ marginBottom: 56 }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginBottom: 20 }}>
            <h2 style={{ fontSize: 24, fontWeight: 700 }}>Seasonal Menu</h2>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {['All', 'Starters', 'Mains', 'Desserts', 'Drinks'].map((c) => (
                <button key={c} type="button" className={\`btn \${cat === c ? 'btn-primary' : ''}\`} onClick={() => setCat(c)}>
                  {c}
                </button>
              ))}
            </div>
          </div>

          <div className="grid-2">
            {items.map((item) => (
              <div key={item.id} className="card" style={{ display: 'flex', justifyContent: 'space-between', gap: 16 }}>
                <div>
                  <div style={{ fontSize: 12, color: '#fbbf24', fontWeight: 600 }}>{item.cat}</div>
                  <h3 style={{ fontSize: 17, fontWeight: 700, marginTop: 2 }}>{item.name}</h3>
                  <p style={{ fontSize: 13, color: 'var(--muted)', marginTop: 4 }}>{item.note}</p>
                </div>
                <div style={{ fontSize: 17, fontWeight: 700 }}>{item.price}</div>
              </div>
            ))}
          </div>
        </section>

        <section id="hours" className="grid-2">
          <div className="card" style={{ display: 'flex', gap: 14 }}>
            <Clock size={20} color="#fbbf24" />
            <div>
              <h3 style={{ fontSize: 16, fontWeight: 700 }}>Service Hours</h3>
              <p style={{ fontSize: 14, color: 'var(--muted)', marginTop: 4 }}>Coffee Bar: 7:30 AM – 3:00 PM · Dinner: 5:00 PM – 10:30 PM</p>
            </div>
          </div>
          <div className="card" style={{ display: 'flex', gap: 14 }}>
            <MapPin size={20} color="#fbbf24" />
            <div>
              <h3 style={{ fontSize: 16, fontWeight: 700 }}>Visit Us</h3>
              <p style={{ fontSize: 14, color: 'var(--muted)', marginTop: 4 }}>418 Mercer Lane · Patio seating &amp; valet parking available</p>
            </div>
          </div>
        </section>
      </main>

      {modalOpen && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.75)', display: 'grid', placeItems: 'center', padding: 20, zIndex: 40 }}>
          <div className="card" style={{ width: 420, maxWidth: '100%' }}>
            <h3 style={{ fontSize: 20, fontWeight: 700, marginBottom: 14 }}>Reserve a Table</h3>
            {reserved ? (
              <div style={{ display: 'grid', gap: 14 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: 14, borderRadius: 10, background: 'rgba(16,185,129,0.14)', color: '#34d399' }}>
                  <CheckCircle2 size={18} /> Table confirmed for {guests} at {time}.
                </div>
                <button type="button" className="btn btn-primary" onClick={() => setModalOpen(false)}>Done</button>
              </div>
            ) : (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  setReserved(true);
                }}
                style={{ display: 'grid', gap: 12 }}
              >
                <select className="input" value={guests} onChange={(e) => setGuests(e.target.value)}>
                  <option>2 Guests</option>
                  <option>4 Guests</option>
                  <option>6 Guests</option>
                </select>
                <select className="input" value={time} onChange={(e) => setTime(e.target.value)}>
                  <option>6:00 PM</option>
                  <option>7:30 PM</option>
                  <option>8:45 PM</option>
                </select>
                <input className="input" placeholder="Reservation name" required />
                <div style={{ display: 'flex', gap: 10 }}>
                  <button type="submit" className="btn btn-primary" style={{ flex: 1 }}>
                    <Calendar size={15} /> Confirm
                  </button>
                  <button type="button" className="btn" onClick={() => setModalOpen(false)}>Cancel</button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
`,
    }),
  },

  'real-estate': {
    id: 'real-estate',
    title: 'Real Estate Portal',
    description: 'Property showcase website with price/location filters, listing detail modal, and agent contact.',
    files: buildViteReactFiles({
      name: 'harborstone-realty',
      title: 'Harborstone Realty — Architectural Homes',
      stylesCss: `
:root { --accent: #10b981; --accent-soft: rgba(16, 185, 129, 0.14); }
.nav-bar { border-bottom: 1px solid var(--border); position: sticky; top: 0; background: rgba(9, 9, 15, 0.9); backdrop-filter: blur(12px); z-index: 20; }
`,
      appTsx: `import { useMemo, useState } from 'react';
import { Calculator, Home, MapPin } from 'lucide-react';

const LISTINGS = [
  { id: 'r1', title: 'Cedar Ridge Glass Pavilion', city: 'Seattle', beds: 4, sqft: 3250, price: 1480000, tint: 'linear-gradient(135deg, rgba(16,185,129,0.32), rgba(15,23,42,0.9))' },
  { id: 'r2', title: 'Sunnyside Courtyard Loft', city: 'Austin', beds: 3, sqft: 2420, price: 890000, tint: 'linear-gradient(135deg, rgba(56,189,248,0.28), rgba(15,23,42,0.9))' },
  { id: 'r3', title: 'Marina Terrace Penthouse', city: 'San Diego', beds: 2, sqft: 1850, price: 1120000, tint: 'linear-gradient(135deg, rgba(99,102,241,0.3), rgba(15,23,42,0.9))' },
  { id: 'r4', title: 'Oakwood Modern Farmhouse', city: 'Austin', beds: 5, sqft: 3900, price: 1650000, tint: 'linear-gradient(135deg, rgba(245,158,11,0.28), rgba(15,23,42,0.9))' },
];

export default function App() {
  const [city, setCity] = useState('All');
  const [minBeds, setMinBeds] = useState(0);
  const [homePrice, setHomePrice] = useState(1120000);
  const [downPct, setDownPct] = useState(20);
  const [selectedTitle, setSelectedTitle] = useState<string | null>(null);

  const visible = useMemo(
    () => LISTINGS.filter((item) => (city === 'All' || item.city === city) && item.beds >= minBeds),
    [city, minBeds],
  );

  const loanAmount = homePrice * (1 - downPct / 100);
  const monthlyRate = 0.0625 / 12;
  const n = 360;
  const estMonthly = Math.round((loanAmount * monthlyRate) / (1 - Math.pow(1 + monthlyRate, -n)));

  return (
    <div>
      <header className="nav-bar">
        <div className="container" style={{ height: 66, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, fontWeight: 800, fontSize: 17 }}>
            <Home size={18} color="#34d399" /> HARBORSTONE
          </div>
          <div style={{ display: 'flex', gap: 10 }}>
            <select className="input" style={{ width: 'auto', padding: '7px 12px' }} value={city} onChange={(e) => setCity(e.target.value)}>
              <option value="All">All Cities</option>
              <option value="Austin">Austin</option>
              <option value="Seattle">Seattle</option>
              <option value="San Diego">San Diego</option>
            </select>
            <select className="input" style={{ width: 'auto', padding: '7px 12px' }} value={minBeds} onChange={(e) => setMinBeds(Number(e.target.value))}>
              <option value={0}>Any Beds</option>
              <option value={3}>3+ Beds</option>
              <option value={4}>4+ Beds</option>
            </select>
          </div>
        </div>
      </header>

      <main className="container" style={{ paddingTop: 48, paddingBottom: 64 }}>
        <div style={{ marginBottom: 32 }}>
          <h1 style={{ fontSize: 34, fontWeight: 800, marginBottom: 8 }}>Curated Architectural Residences</h1>
          <p style={{ fontSize: 15, color: 'var(--muted)' }}>{visible.length} private listings matching your criteria</p>
        </div>

        <section className="grid-2" style={{ marginBottom: 42 }}>
          {visible.map((item) => (
            <article key={item.id} className="card">
              <div style={{ height: 150, borderRadius: 12, background: item.tint, padding: 14, display: 'flex', alignItems: 'end', justifyContent: 'space-between', marginBottom: 14 }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 600 }}>
                  <MapPin size={14} /> {item.city}
                </span>
                <span style={{ fontSize: 18, fontWeight: 800 }}>\${item.price.toLocaleString()}</span>
              </div>
              <h2 style={{ fontSize: 19, fontWeight: 700, marginBottom: 6 }}>{item.title}</h2>
              <p style={{ fontSize: 13.5, color: 'var(--muted)', marginBottom: 14 }}>
                {item.beds} Bedrooms · {item.sqft.toLocaleString()} sq ft
              </p>
              <div style={{ display: 'flex', gap: 10 }}>
                <button type="button" className="btn btn-primary" onClick={() => setSelectedTitle(item.title)}>
                  Schedule Private Tour
                </button>
                <button type="button" className="btn" onClick={() => setHomePrice(item.price)}>
                  Estimate Payment
                </button>
              </div>
            </article>
          ))}
        </section>

        <section className="card">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 16 }}>
            <Calculator size={18} color="#34d399" />
            <h2 style={{ fontSize: 20, fontWeight: 700 }}>Interactive Mortgage Estimator (30-yr @ 6.25%)</h2>
          </div>
          <div className="grid-3" style={{ alignItems: 'center' }}>
            <label style={{ display: 'grid', gap: 6, fontSize: 13 }}>
              <span style={{ color: 'var(--muted)' }}>Property Price ($)</span>
              <input className="input" type="number" step={10000} value={homePrice} onChange={(e) => setHomePrice(Number(e.target.value) || 0)} />
            </label>
            <label style={{ display: 'grid', gap: 6, fontSize: 13 }}>
              <span style={{ color: 'var(--muted)' }}>Down Payment ({downPct}%)</span>
              <input type="range" min={5} max={50} value={downPct} onChange={(e) => setDownPct(Number(e.target.value))} />
            </label>
            <div style={{ padding: 16, borderRadius: 12, background: 'var(--bg)', border: '1px solid var(--border)' }}>
              <div style={{ fontSize: 12, color: 'var(--muted)' }}>Estimated Monthly P&amp;I</div>
              <div style={{ fontSize: 26, fontWeight: 800, color: '#34d399' }}>\${estMonthly.toLocaleString()}/mo</div>
            </div>
          </div>
        </section>
      </main>

      {selectedTitle && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.75)', display: 'grid', placeItems: 'center', padding: 20, zIndex: 40 }}>
          <div className="card" style={{ width: 420, maxWidth: '100%' }}>
            <h3 style={{ fontSize: 18, fontWeight: 700, marginBottom: 8 }}>Tour Request Confirmed</h3>
            <p style={{ fontSize: 14, color: 'var(--muted)', marginBottom: 16 }}>
              Senior Advisor Maya Lin has reserved a private showing inquiry for <strong>{selectedTitle}</strong>.
            </p>
            <button type="button" className="btn btn-primary" onClick={() => setSelectedTitle(null)}>Close</button>
          </div>
        </div>
      )}
    </div>
  );
}
`,
    }),
  },

  'medical-clinic': {
    id: 'medical-clinic',
    title: 'Medical & Clinic',
    description:
      'Healthcare clinic website with departments, doctor directory, patient portal info, and appointment booking.',
    files: buildViteReactFiles({
      name: 'meridian-health-clinic',
      title: 'Meridian Health — Primary & Specialty Care',
      stylesCss: `
:root { --accent: #06b6d4; --accent-soft: rgba(6, 182, 212, 0.15); }
.nav-bar { border-bottom: 1px solid var(--border); position: sticky; top: 0; background: rgba(9, 9, 15, 0.9); backdrop-filter: blur(12px); z-index: 20; }
`,
      appTsx: `import { useState } from 'react';
import { CalendarCheck, CheckCircle2, Clock, Stethoscope } from 'lucide-react';

const DOCTORS = [
  { id: 'd1', name: 'Dr. Farah Siddiqui, MD', dept: 'Cardiology', nextSlot: 'Tomorrow · 9:30 AM', experience: '14 yrs experience' },
  { id: 'd2', name: 'Dr. David Alvarez, MD', dept: 'Family Medicine', nextSlot: 'Today · 3:15 PM', experience: '11 yrs experience' },
  { id: 'd3', name: 'Dr. Hannah Cho, MD', dept: 'Dermatology', nextSlot: 'Thu · 11:00 AM', experience: '9 yrs experience' },
  { id: 'd4', name: 'Dr. Samuel Okafor, MD', dept: 'Pediatrics', nextSlot: 'Tomorrow · 1:45 PM', experience: '16 yrs experience' },
];

export default function App() {
  const [dept, setDept] = useState('All');
  const [selectedDoctor, setSelectedDoctor] = useState(DOCTORS[0].name);
  const [booked, setBooked] = useState(false);

  const visibleDoctors = dept === 'All' ? DOCTORS : DOCTORS.filter((d) => d.dept === dept);

  return (
    <div>
      <header className="nav-bar">
        <div className="container" style={{ height: 66, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, fontWeight: 800, fontSize: 17 }}>
            <Stethoscope size={19} color="#22d3ee" /> MERIDIAN HEALTH
          </div>
          <a href="#book" className="btn btn-primary" style={{ padding: '8px 15px', fontSize: 13 }}>Book Appointment</a>
        </div>
      </header>

      <main className="container" style={{ paddingTop: 52, paddingBottom: 68 }}>
        <section style={{ maxWidth: 740, marginBottom: 48 }}>
          <p style={{ fontSize: 13, fontWeight: 700, color: '#22d3ee', marginBottom: 10 }}>Same-Week Appointments · Digital Records</p>
          <h1 style={{ fontSize: 'clamp(2.2rem, 4.5vw, 3.3rem)', fontWeight: 800, lineHeight: 1.08, marginBottom: 14 }}>
            Thoughtful, evidence-based care built around your schedule.
          </h1>
          <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap', color: 'var(--muted)', fontSize: 14 }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><Clock size={15} color="#22d3ee" /> Mon–Sat: 7:30 AM – 7:00 PM</span>
            <span>Most major insurance plans accepted</span>
          </div>
        </section>

        <section style={{ marginBottom: 48 }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginBottom: 18 }}>
            <h2 style={{ fontSize: 22, fontWeight: 700 }}>Clinical Directory</h2>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {['All', 'Family Medicine', 'Cardiology', 'Dermatology', 'Pediatrics'].map((d) => (
                <button key={d} type="button" className={\`btn \${dept === d ? 'btn-primary' : ''}\`} onClick={() => setDept(d)}>
                  {d}
                </button>
              ))}
            </div>
          </div>

          <div className="grid-2">
            {visibleDoctors.map((doc) => (
              <div key={doc.id} className="card">
                <div style={{ fontSize: 12, color: '#22d3ee', fontWeight: 700 }}>{doc.dept}</div>
                <h3 style={{ fontSize: 18, fontWeight: 700, margin: '4px 0' }}>{doc.name}</h3>
                <p style={{ fontSize: 13.5, color: 'var(--muted)', marginBottom: 14 }}>{doc.experience} · Next opening: {doc.nextSlot}</p>
                <a href="#book" className="btn" onClick={() => { setSelectedDoctor(doc.name); setBooked(false); }}>
                  Select Clinician
                </a>
              </div>
            ))}
          </div>
        </section>

        <section id="book" className="card" style={{ maxWidth: 640 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 14 }}>
            <CalendarCheck size={19} color="#22d3ee" />
            <h2 style={{ fontSize: 21, fontWeight: 700 }}>Request Clinic Visit</h2>
          </div>

          {booked ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: 14, borderRadius: 10, background: 'rgba(16,185,129,0.14)', color: '#34d399' }}>
              <CheckCircle2 size={18} /> Visit request confirmed with {selectedDoctor}. Check-in link sent via SMS.
            </div>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setBooked(true);
              }}
              style={{ display: 'grid', gap: 12 }}
            >
              <select className="input" value={selectedDoctor} onChange={(e) => setSelectedDoctor(e.target.value)}>
                {DOCTORS.map((d) => (
                  <option key={d.id} value={d.name}>{d.name} ({d.dept})</option>
                ))}
              </select>
              <div className="grid-2">
                <input className="input" placeholder="Patient full name" required />
                <input className="input" type="tel" placeholder="Phone number" required />
              </div>
              <button type="submit" className="btn btn-primary" style={{ justifySelf: 'start' }}>Confirm Appointment</button>
            </form>
          )}
        </section>
      </main>
    </div>
  );
}
`,
    }),
  },

  'editorial-magazine': {
    id: 'editorial-magazine',
    title: 'Blog & Magazine',
    description:
      'Editorial news & blog website with featured lead story, topic filters, article reader, and newsletter.',
    files: buildViteReactFiles({
      name: 'monograph-editorial',
      title: 'The Monograph — Technology & Culture Journal',
      stylesCss: `
:root { --accent: #e11d48; --accent-soft: rgba(225, 29, 72, 0.15); }
.nav-bar { border-bottom: 1px solid var(--border); position: sticky; top: 0; background: rgba(9, 9, 15, 0.92); backdrop-filter: blur(12px); z-index: 20; }
`,
      appTsx: `import { useState } from 'react';
import { BookOpen, CheckCircle2, Mail } from 'lucide-react';

const ARTICLES = [
  { id: 'a1', topic: 'Architecture', title: 'Why Local-First Software Is Quietly Winning Back Speed', readTime: '7 min read', author: 'Clara Jensen', body: 'When state lives close to the user and sync happens asynchronously in the background, latency drops from hundreds of milliseconds to single-frame updates.' },
  { id: 'a2', topic: 'Design', title: 'The Return of Crisp Editorial Grids in Modern Web Apps', readTime: '5 min read', author: 'Tariq Hassan', body: 'Strong typographic scale and generous margins outperform decorative gradients whenever clarity and trust matter.' },
  { id: 'a3', topic: 'Economics', title: 'How Small Product Teams Sustain High Margins Without Bloat', readTime: '6 min read', author: 'Nina Brooks', body: 'Focused teams shipping cohesive workflows spend less time coordinating dependencies and more time talking directly to customers.' },
];

export default function App() {
  const [topic, setTopic] = useState('All');
  const [reading, setReading] = useState(ARTICLES[0]);
  const [subscribed, setSubscribed] = useState(false);

  const visible = topic === 'All' ? ARTICLES : ARTICLES.filter((a) => a.topic === topic);

  return (
    <div>
      <header className="nav-bar">
        <div className="container" style={{ height: 66, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, fontWeight: 800, fontSize: 18 }}>
            <BookOpen size={18} color="#fb7185" /> THE MONOGRAPH
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            {['All', 'Architecture', 'Design', 'Economics'].map((t) => (
              <button key={t} type="button" className={\`btn \${topic === t ? 'btn-primary' : ''}\`} style={{ padding: '6px 12px', fontSize: 13 }} onClick={() => setTopic(t)}>
                {t}
              </button>
            ))}
          </div>
        </div>
      </header>

      <main className="container" style={{ paddingTop: 48, paddingBottom: 68 }}>
        <section className="card" style={{ marginBottom: 32, padding: 28 }}>
          <div style={{ fontSize: 12, color: '#fb7185', fontWeight: 700, textTransform: 'uppercase' }}>Featured Essay · {reading.topic}</div>
          <h1 style={{ fontSize: 'clamp(1.8rem, 3.6vw, 2.7rem)', fontWeight: 800, lineHeight: 1.12, margin: '10px 0' }}>{reading.title}</h1>
          <div style={{ fontSize: 13, color: 'var(--muted)', marginBottom: 14 }}>By {reading.author} · {reading.readTime}</div>
          <p style={{ fontSize: 16, maxWidth: 740, color: '#e2e8f0' }}>{reading.body}</p>
        </section>

        <section className="grid-3" style={{ marginBottom: 42 }}>
          {visible.map((article) => (
            <article key={article.id} className="card" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
              <div>
                <div style={{ fontSize: 12, color: '#fb7185', fontWeight: 700 }}>{article.topic} · {article.readTime}</div>
                <h2 style={{ fontSize: 18, fontWeight: 700, margin: '8px 0' }}>{article.title}</h2>
                <p style={{ fontSize: 13.5, color: 'var(--muted)', marginBottom: 16 }}>{article.body}</p>
              </div>
              <button type="button" className="btn" onClick={() => setReading(article)}>Read in Feature View</button>
            </article>
          ))}
        </section>

        <section className="card" style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 16 }}>
          <div>
            <h2 style={{ fontSize: 20, fontWeight: 700 }}>Sunday Dispatch Newsletter</h2>
            <p style={{ fontSize: 14, color: 'var(--muted)' }}>One long-form essay delivered every Sunday morning.</p>
          </div>
          {subscribed ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: '#34d399', fontWeight: 600 }}>
              <CheckCircle2 size={18} /> Subscribed to Sunday Dispatch.
            </div>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setSubscribed(true);
              }}
              style={{ display: 'flex', gap: 10 }}
            >
              <input className="input" type="email" placeholder="reader@domain.com" required />
              <button type="submit" className="btn btn-primary"><Mail size={15} /> Subscribe</button>
            </form>
          )}
        </section>
      </main>
    </div>
  );
}
`,
    }),
  },

  'fitness-studio': {
    id: 'fitness-studio',
    title: 'Fitness & Gym',
    description: 'Athletic club website with weekly class timetable, trainer lineup, membership plans, and free pass.',
    files: buildViteReactFiles({
      name: 'kinetic-athletic-club',
      title: 'Kinetic Club — Strength & Conditioning',
      stylesCss: `
:root { --accent: #f97316; --accent-soft: rgba(249, 115, 22, 0.15); }
.nav-bar { border-bottom: 1px solid var(--border); position: sticky; top: 0; background: rgba(9, 9, 15, 0.92); backdrop-filter: blur(12px); z-index: 20; }
`,
      appTsx: `import { useState } from 'react';
import { CheckCircle2, Dumbbell } from 'lucide-react';

const CLASSES = [
  { id: 'f1', day: 'Mon', time: '07:00 AM', name: 'Metabolic Kettlebell Conditioning', coach: 'Coach Devon', spots: 4 },
  { id: 'f2', day: 'Tue', time: '06:00 PM', name: 'Barbell Strength Foundations', coach: 'Coach Mara', spots: 6 },
  { id: 'f3', day: 'Thu', time: '07:30 AM', name: 'Engine Endurance & Erg Intervals', coach: 'Coach Devon', spots: 8 },
  { id: 'f4', day: 'Sat', time: '09:30 AM', name: 'Athletic Mobility & Recovery Flow', coach: 'Coach Priya', spots: 5 },
];

export default function App() {
  const [day, setDay] = useState('All');
  const [bookedClass, setBookedClass] = useState<string | null>(null);
  const [passIssued, setPassIssued] = useState(false);

  const visible = day === 'All' ? CLASSES : CLASSES.filter((c) => c.day === day);

  return (
    <div>
      <header className="nav-bar">
        <div className="container" style={{ height: 66, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, fontWeight: 800, fontSize: 17 }}>
            <Dumbbell size={18} color="#fb923c" /> KINETIC CLUB
          </div>
          <button type="button" className="btn btn-primary" onClick={() => setPassIssued(true)}>Claim 7-Day Pass</button>
        </div>
      </header>

      <main className="container" style={{ paddingTop: 52, paddingBottom: 68 }}>
        <section style={{ maxWidth: 740, marginBottom: 48 }}>
          <p style={{ fontSize: 13, fontWeight: 700, color: '#fb923c', marginBottom: 10 }}>Small-Group Coaching · Open Gym Floor</p>
          <h1 style={{ fontSize: 'clamp(2.2rem, 4.8vw, 3.5rem)', fontWeight: 800, lineHeight: 1.07, marginBottom: 14 }}>
            Train with structured progression and Olympic-grade equipment.
          </h1>
          {passIssued && (
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, padding: '10px 14px', borderRadius: 10, background: 'rgba(16,185,129,0.14)', color: '#34d399', fontSize: 14, fontWeight: 600 }}>
              <CheckCircle2 size={17} /> Your 7-Day Guest Pass is active. Present code KINETIC7 at reception.
            </div>
          )}
        </section>

        <section style={{ marginBottom: 44 }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginBottom: 18 }}>
            <h2 style={{ fontSize: 22, fontWeight: 700 }}>Weekly Class Timetable</h2>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {['All', 'Mon', 'Tue', 'Thu', 'Sat'].map((d) => (
                <button key={d} type="button" className={\`btn \${day === d ? 'btn-primary' : ''}\`} onClick={() => setDay(d)}>
                  {d}
                </button>
              ))}
            </div>
          </div>

          <div className="grid-2">
            {visible.map((cls) => (
              <div key={cls.id} className="card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 14 }}>
                <div>
                  <div style={{ fontSize: 12, color: '#fb923c', fontWeight: 700 }}>{cls.day} · {cls.time}</div>
                  <h3 style={{ fontSize: 17, fontWeight: 700, margin: '4px 0' }}>{cls.name}</h3>
                  <div style={{ fontSize: 13, color: 'var(--muted)' }}>{cls.coach} · {cls.spots} spots open</div>
                </div>
                <button type="button" className="btn btn-primary" onClick={() => setBookedClass(cls.name)}>
                  {bookedClass === cls.name ? 'Booked' : 'Reserve'}
                </button>
              </div>
            ))}
          </div>
        </section>

        <section className="grid-3">
          {[
            { plan: 'Open Floor', price: '$89/mo', perk: 'Full 24/7 turf, racks, and recovery lounge access.' },
            { plan: 'Unlimited Classes', price: '$149/mo', perk: 'All coached strength & conditioning sessions included.' },
            { plan: '1-on-1 Performance', price: '$280/mo', perk: 'Bi-weekly coach programming and quarterly DEXA metrics.' },
          ].map((tier) => (
            <div key={tier.plan} className="card">
              <div style={{ fontSize: 15, fontWeight: 700 }}>{tier.plan}</div>
              <div style={{ fontSize: 28, fontWeight: 800, margin: '8px 0' }}>{tier.price}</div>
              <p style={{ fontSize: 13.5, color: 'var(--muted)' }}>{tier.perk}</p>
            </div>
          ))}
        </section>
      </main>
    </div>
  );
}
`,
    }),
  },

  'hotel-travel': {
    id: 'hotel-travel',
    title: 'Hotel & Travel',
    description:
      'Boutique resort and travel booking website with destination guides, room gallery, and date availability.',
    files: buildViteReactFiles({
      name: 'solis-boutique-resort',
      title: 'Hotel Solis — Coastal Sanctuary',
      stylesCss: `
:root { --accent: #0ea5e9; --accent-soft: rgba(14, 165, 233, 0.16); }
.nav-bar { border-bottom: 1px solid var(--border); position: sticky; top: 0; background: rgba(9, 9, 15, 0.9); backdrop-filter: blur(12px); z-index: 20; }
`,
      appTsx: `import { useState } from 'react';
import { CheckCircle2, Plane } from 'lucide-react';

const SUITES = [
  { id: 's1', name: 'Oceanfront Cliff Suite', size: '680 sq ft · Private terrace', rate: 390, tint: 'linear-gradient(135deg, rgba(14,165,233,0.34), rgba(15,23,42,0.9))' },
  { id: 's2', name: 'Cypress Courtyard Villa', size: '920 sq ft · Plunge pool', rate: 540, tint: 'linear-gradient(135deg, rgba(16,185,129,0.28), rgba(15,23,42,0.9))' },
  { id: 's3', name: 'Terrace Garden Studio', size: '480 sq ft · Breakfast included', rate: 280, tint: 'linear-gradient(135deg, rgba(245,158,11,0.28), rgba(15,23,42,0.9))' },
];

export default function App() {
  const [nights, setNights] = useState(3);
  const [selectedSuite, setSelectedSuite] = useState(SUITES[0]);
  const [confirmed, setConfirmed] = useState(false);

  return (
    <div>
      <header className="nav-bar">
        <div className="container" style={{ height: 66, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, fontWeight: 800, fontSize: 17 }}>
            <Plane size={18} color="#38bdf8" /> HOTEL SOLIS
          </div>
          <div style={{ fontSize: 13, color: 'var(--muted)' }}>Big Sur Coast · Boutique Retreat</div>
        </div>
      </header>

      <main className="container" style={{ paddingTop: 52, paddingBottom: 68 }}>
        <section style={{ maxWidth: 740, marginBottom: 44 }}>
          <h1 style={{ fontSize: 'clamp(2.2rem, 4.8vw, 3.4rem)', fontWeight: 800, lineHeight: 1.07, marginBottom: 14 }}>
            Coastal timber suites perched above the Pacific horizon.
          </h1>
          <p style={{ fontSize: 17, color: 'var(--muted)' }}>
            Heated cedar mineral pools, guided coastal trails, and locally sourced farm dinners.
          </p>
        </section>

        <section className="grid-3" style={{ marginBottom: 32 }}>
          {SUITES.map((suite) => (
            <article key={suite.id} className="card" style={{ borderColor: selectedSuite.id === suite.id ? 'var(--accent)' : 'var(--border)' }}>
              <div style={{ height: 130, borderRadius: 12, background: suite.tint, padding: 14, display: 'flex', alignItems: 'end', justifyContent: 'space-between', marginBottom: 14 }}>
                <span style={{ fontWeight: 700, fontSize: 14 }}>\${suite.rate}/night</span>
              </div>
              <h2 style={{ fontSize: 18, fontWeight: 700, marginBottom: 4 }}>{suite.name}</h2>
              <p style={{ fontSize: 13.5, color: 'var(--muted)', marginBottom: 14 }}>{suite.size}</p>
              <button type="button" className={\`btn \${selectedSuite.id === suite.id ? 'btn-primary' : ''}\`} style={{ width: '100%' }} onClick={() => { setSelectedSuite(suite); setConfirmed(false); }}>
                {selectedSuite.id === suite.id ? 'Selected Suite' : 'Select Suite'}
              </button>
            </article>
          ))}
        </section>

        <section className="card" style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 18 }}>
          <div>
            <div style={{ fontSize: 12, color: '#38bdf8', fontWeight: 700 }}>Stay Calculator</div>
            <div style={{ fontSize: 20, fontWeight: 700 }}>{selectedSuite.name}</div>
            <div style={{ fontSize: 14, color: 'var(--muted)' }}>{nights} nights × \${selectedSuite.rate} = <strong>\${nights * selectedSuite.rate}</strong></div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
              Nights:
              <input className="input" style={{ width: 80 }} type="number" min={1} max={14} value={nights} onChange={(e) => setNights(Math.max(1, Number(e.target.value) || 1))} />
            </label>
            {confirmed ? (
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, color: '#34d399', fontWeight: 600 }}>
                <CheckCircle2 size={18} /> Suite Held
              </div>
            ) : (
              <button type="button" className="btn btn-primary" onClick={() => setConfirmed(true)}>Reserve Stay</button>
            )}
          </div>
        </section>
      </main>
    </div>
  );
}
`,
    }),
  },

  'online-academy': {
    id: 'online-academy',
    title: 'Course & Academy',
    description: 'Online learning website with course catalog, syllabus preview, instructor profiles, and enrollment.',
    files: buildViteReactFiles({
      name: 'northbridge-academy',
      title: 'Northbridge Academy — Applied Engineering Courses',
      stylesCss: `
:root { --accent: #14b8a6; --accent-soft: rgba(20, 184, 166, 0.15); }
.nav-bar { border-bottom: 1px solid var(--border); position: sticky; top: 0; background: rgba(9, 9, 15, 0.92); backdrop-filter: blur(12px); z-index: 20; }
`,
      appTsx: `import { useState } from 'react';
import { CheckCircle2, GraduationCap, Search } from 'lucide-react';

const COURSES = [
  { id: 'c1', level: 'Intermediate', title: 'Distributed TypeScript Systems', instructor: 'Elena Vance', lessons: 24, modules: ['Idempotent Message Queues', 'Graceful Backpressure', 'Observability & Tracing'] },
  { id: 'c2', level: 'Beginner', title: 'Modern CSS Layout & Typography', instructor: 'Omar Darwish', lessons: 18, modules: ['Fluid Type Scales', 'Grid Subgrids & Intrinsic Sizing', 'Accessible Contrast Tokens'] },
  { id: 'c3', level: 'Advanced', title: 'Browser Performance Profiling', instructor: 'Kenji Sato', lessons: 20, modules: ['Main-Thread Flamegraphs', 'Memory Leak Audits', 'Zero-CLS Hydration'] },
];

export default function App() {
  const [search, setSearch] = useState('');
  const [enrolledIds, setEnrolledIds] = useState<string[]>([]);
  const [expandedId, setExpandedId] = useState<string>('c1');

  const visible = COURSES.filter((c) => c.title.toLowerCase().includes(search.toLowerCase()) || c.level.toLowerCase().includes(search.toLowerCase()));

  const toggleEnroll = (id: string) => {
    setEnrolledIds((prev) => (prev.includes(id) ? prev : [...prev, id]));
  };

  return (
    <div>
      <header className="nav-bar">
        <div className="container" style={{ height: 66, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, fontWeight: 800, fontSize: 17 }}>
            <GraduationCap size={20} color="#2dd4bf" /> NORTHBRIDGE ACADEMY
          </div>
          <div style={{ position: 'relative', width: 260 }}>
            <Search size={14} style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)', color: 'var(--muted)' }} />
            <input className="input" style={{ paddingLeft: 34 }} placeholder="Search tracks..." value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
        </div>
      </header>

      <main className="container" style={{ paddingTop: 48, paddingBottom: 68 }}>
        <div style={{ marginBottom: 32 }}>
          <h1 style={{ fontSize: 34, fontWeight: 800, marginBottom: 8 }}>Cohort-Based Engineering Curriculum</h1>
          <p style={{ fontSize: 15, color: 'var(--muted)' }}>Hands-on architecture labs taught by staff practitioners. Enrolled: {enrolledIds.length}</p>
        </div>

        <section className="grid-3">
          {visible.map((course) => {
            const isEnrolled = enrolledIds.includes(course.id);
            const isExpanded = expandedId === course.id;
            return (
              <article key={course.id} className="card" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
                <div>
                  <div style={{ fontSize: 12, color: '#2dd4bf', fontWeight: 700 }}>{course.level} · {course.lessons} lessons</div>
                  <h2 style={{ fontSize: 19, fontWeight: 700, margin: '6px 0' }}>{course.title}</h2>
                  <p style={{ fontSize: 13.5, color: 'var(--muted)', marginBottom: 14 }}>Instructor: {course.instructor}</p>

                  <button type="button" className="btn" style={{ width: '100%', marginBottom: 12 }} onClick={() => setExpandedId(isExpanded ? '' : course.id)}>
                    {isExpanded ? 'Hide Syllabus' : 'Preview Syllabus'}
                  </button>

                  {isExpanded && (
                    <ul style={{ listStyle: 'none', display: 'grid', gap: 6, marginBottom: 14, fontSize: 13, color: 'var(--muted)' }}>
                      {course.modules.map((m, i) => (
                        <li key={m}>{i + 1}. {m}</li>
                      ))}
                    </ul>
                  )}
                </div>

                <button type="button" className={\`btn \${isEnrolled ? '' : 'btn-primary'}\`} onClick={() => toggleEnroll(course.id)}>
                  {isEnrolled ? <><CheckCircle2 size={15} color="#34d399" /> Enrolled</> : 'Enroll in Track'}
                </button>
              </article>
            );
          })}
        </section>
      </main>
    </div>
  );
}
`,
    }),
  },

  'corporate-law': {
    id: 'corporate-law',
    title: 'Law & Consulting',
    description: 'Executive advisory & law firm website with practice areas, partner profiles, and consultation form.',
    files: buildViteReactFiles({
      name: 'sterling-hart-advisory',
      title: 'Sterling & Hart LLP — Corporate Counsel',
      stylesCss: `
:root { --accent: #64748b; --accent-soft: rgba(100, 116, 139, 0.2); }
.nav-bar { border-bottom: 1px solid var(--border); position: sticky; top: 0; background: rgba(9, 9, 15, 0.92); backdrop-filter: blur(12px); z-index: 20; }
`,
      appTsx: `import { useState } from 'react';
import { CheckCircle2, Scale, Send } from 'lucide-react';

const PRACTICES = [
  { id: 'p1', title: 'Venture Financings & M&A', summary: 'Cross-border term sheets, secondary liquidity, and strategic acquisitions from Seed through IPO.' },
  { id: 'p2', title: 'Intellectual Property & AI Governance', summary: 'Global patent strategy, commercial licensing, and regulatory compliance frameworks.' },
  { id: 'p3', title: 'Executive Compensation & Governance', summary: 'Board structuring, equity incentive plans, and fiduciary advisory for growth companies.' },
];

export default function App() {
  const [practice, setPractice] = useState(PRACTICES[0].title);
  const [sent, setSent] = useState(false);

  return (
    <div>
      <header className="nav-bar">
        <div className="container" style={{ height: 66, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, fontWeight: 800, fontSize: 17 }}>
            <Scale size={18} color="#cbd5e1" /> STERLING &amp; HART LLP
          </div>
          <a href="#consult" className="btn btn-primary" style={{ padding: '8px 15px', fontSize: 13 }}>Request Consultation</a>
        </div>
      </header>

      <main className="container" style={{ paddingTop: 58, paddingBottom: 72 }}>
        <section style={{ maxWidth: 760, marginBottom: 52 }}>
          <p style={{ fontSize: 13, fontWeight: 700, color: '#94a3b8', letterSpacing: '0.05em', textTransform: 'uppercase', marginBottom: 10 }}>
            New York · London · Singapore
          </p>
          <h1 style={{ fontSize: 'clamp(2.2rem, 4.8vw, 3.5rem)', fontWeight: 800, lineHeight: 1.08, marginBottom: 16 }}>
            Strategic corporate counsel for high-growth technology enterprises.
          </h1>
          <p style={{ fontSize: 17, color: 'var(--muted)' }}>
            Over $14B in closed venture and strategic transactions advised over the past decade.
          </p>
        </section>

        <section className="grid-3" style={{ marginBottom: 52 }}>
          {PRACTICES.map((area) => (
            <div key={area.id} className="card">
              <h2 style={{ fontSize: 18, fontWeight: 700, marginBottom: 8 }}>{area.title}</h2>
              <p style={{ fontSize: 14, color: 'var(--muted)', marginBottom: 14 }}>{area.summary}</p>
              <a href="#consult" className="btn" onClick={() => { setPractice(area.title); setSent(false); }}>
                Consult Practice Lead
              </a>
            </div>
          ))}
        </section>

        <section id="consult" className="card" style={{ maxWidth: 660 }}>
          <h2 style={{ fontSize: 21, fontWeight: 700, marginBottom: 8 }}>Confidential Consultation Request</h2>
          <p style={{ fontSize: 13.5, color: 'var(--muted)', marginBottom: 16 }}>Selected Practice: {practice}</p>

          {sent ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: 14, borderRadius: 10, background: 'rgba(16,185,129,0.14)', color: '#34d399' }}>
              <CheckCircle2 size={18} /> Conflict check &amp; partner scheduling initiated.
            </div>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setSent(true);
              }}
              style={{ display: 'grid', gap: 12 }}
            >
              <div className="grid-2">
                <input className="input" placeholder="Executive name" required />
                <input className="input" type="email" placeholder="Corporate email" required />
              </div>
              <textarea className="input" rows={4} placeholder="Brief overview of transaction or advisory scope..." required />
              <button type="submit" className="btn btn-primary" style={{ justifySelf: 'start' }}>
                <Send size={15} /> Submit Confidential Inquiry
              </button>
            </form>
          )}
        </section>
      </main>
    </div>
  );
}
`,
    }),
  },
};
