'use client';

import { startTransition, useEffect, useEffectEvent, useRef, useState, useTransition, type CSSProperties, type TouchEvent } from 'react';
import { ArrowLeft, ArrowRight, CalendarDays, Sparkles, X } from 'lucide-react';
import { dismissAdvancePreview, joinAdvanceWaitlist } from './actions';

const PREVIEW_READ_DURATION_MS = 3000;
const formatPrice = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });

const previewSlides = [
  {
    kicker: 'Session one',
    title: 'AI workflows with tool calling',
    body: 'Connect model calls, tools, and structured outputs into a repeatable workflow. Add checks to make each step easier to verify.',
    visual: 'workflow',
  },
  {
    kicker: 'Session two',
    title: 'Agentic RAG + MCP',
    body: 'Build an agent that decides what to look up, uses Model Context Protocol (MCP) to connect to tools and data, and grounds its answers in retrieved sources.',
    visual: 'context',
  },
  {
    kicker: 'Session three · Second capstone project',
    title: 'Multi-agent research',
    body: 'Build a team of agents that research a question in parallel, check one another’s findings, and combine the evidence into a report.',
    visual: 'agents',
  },
  {
    kicker: 'Interview practice',
    title: 'AI Interview with Maya',
    body: 'Practise in a live voice mock interview. Choose Early career, Mid-level, or Senior to get questions and follow-ups tailored to your level.',
    visual: 'interview-levels',
  },
  {
    kicker: 'Early access',
    title: 'Advance Track waitlist',
    body: 'Join the waitlist to hear when enrollment opens and get the first chance to reserve your place.',
    visual: 'early-access',
  },
];

function SessionDiagram({ visual }: { visual: string }) {
  const markerId = `diagram-arrow-${visual}`;
  const arrows = <defs><marker id={markerId} markerWidth="8" markerHeight="8" refX="6" refY="4" orient="auto"><path d="M1 1 L6 4 L1 7" fill="none" stroke="currentColor" strokeWidth="1.2" /></marker></defs>;
  const edge = (d: string, dashed = false) => <path key={d} className={`advance-diagram-edge${dashed ? ' is-dashed' : ''}`} d={d} markerEnd={`url(#${markerId})`} />;

  if (visual === 'workflow') return <svg className="advance-diagram" viewBox="0 0 400 360" role="img" aria-label="Workflow diagram: a user request goes to a router, which coordinates a researcher and chart generator through tool calls before returning a final answer.">
    {arrows}
    {edge('M200 62 V94')}
    {edge('M151 133 C124 140 104 154 89 174')}
    {edge('M249 133 C276 140 296 154 311 174')}
    {edge('M91 242 C112 267 148 282 181 292')}
    {edge('M309 242 C288 267 252 282 219 292')}
    {edge('M200 292 C278 264 287 114 239 111', true)}
    <rect className="advance-diagram-node is-main" x="135" y="12" width="130" height="50" rx="9" />
    <text className="advance-diagram-title" x="200" y="34">User request</text><text className="advance-diagram-note" x="200" y="50">goal + context</text>
    <path className="advance-diagram-node is-router" d="M200 91 L251 125 L200 159 L149 125Z" />
    <text className="advance-diagram-title" x="200" y="123">Router</text><text className="advance-diagram-note" x="200" y="137">choose next step</text>
    <rect className="advance-diagram-node" x="17" y="174" width="132" height="68" rx="11" />
    <text className="advance-diagram-title" x="83" y="199">Researcher</text><text className="advance-diagram-note" x="83" y="216">search sources</text><text className="advance-diagram-note" x="83" y="230">or finish</text>
    <rect className="advance-diagram-node" x="251" y="174" width="132" height="68" rx="11" />
    <text className="advance-diagram-title" x="317" y="199">Chart generator</text><text className="advance-diagram-note" x="317" y="216">run code</text><text className="advance-diagram-note" x="317" y="230">format output</text>
    <rect className="advance-diagram-node is-tool" x="144" y="292" width="112" height="48" rx="9" />
    <text className="advance-diagram-title" x="200" y="313">Tool call</text><text className="advance-diagram-note" x="200" y="328">search · execute</text>
    <text className="advance-diagram-edge-label" x="200" y="82">route</text><text className="advance-diagram-edge-label" x="200" y="272">tools return results</text>
  </svg>;

  if (visual === 'context') return <svg className="advance-diagram" viewBox="0 0 400 360" role="img" aria-label="Retrieval diagram: a question is planned, relevant knowledge is retrieved and ranked, then used to form a grounded answer.">
    {arrows}
    {edge('M200 59 V91')}
    {edge('M200 147 V178')}
    {edge('M145 212 C117 215 97 225 84 246')}
    {edge('M255 212 C283 215 303 225 316 246')}
    {edge('M84 298 C108 326 145 335 176 337')}
    {edge('M316 298 C292 326 255 335 224 337')}
    <rect className="advance-diagram-node is-main" x="135" y="9" width="130" height="50" rx="9" />
    <text className="advance-diagram-title" x="200" y="31">Question</text><text className="advance-diagram-note" x="200" y="47">what should I know?</text>
    <rect className="advance-diagram-node is-router" x="133" y="91" width="134" height="56" rx="10" />
    <text className="advance-diagram-title" x="200" y="115">Query planner</text><text className="advance-diagram-note" x="200" y="132">decide what to retrieve</text>
    <rect className="advance-diagram-node" x="18" y="246" width="132" height="52" rx="10" />
    <text className="advance-diagram-title" x="84" y="268">Knowledge base</text><text className="advance-diagram-note" x="84" y="284">chunks + citations</text>
    <rect className="advance-diagram-node" x="250" y="246" width="132" height="52" rx="10" />
    <text className="advance-diagram-title" x="316" y="268">Rank results</text><text className="advance-diagram-note" x="316" y="284">keep useful context</text>
    <rect className="advance-diagram-node is-tool" x="145" y="314" width="110" height="42" rx="9" />
    <text className="advance-diagram-title" x="200" y="333">Grounded answer</text><text className="advance-diagram-note" x="200" y="347">with sources</text>
    <text className="advance-diagram-edge-label" x="200" y="169">retrieve</text>
  </svg>;

  if (visual === 'agents') return <svg className="advance-diagram" viewBox="0 0 400 360" role="img" aria-label="Multi-agent research diagram: a coordinator assigns parallel research tasks, then a reviewer checks and combines findings into one report.">
    {arrows}
    {edge('M200 60 V94')}
    {edge('M169 145 C139 157 107 169 82 187')}
    {edge('M200 149 V184')}
    {edge('M231 145 C261 157 293 169 318 187')}
    {edge('M83 250 C111 280 145 296 174 305')}
    {edge('M200 246 V295')}
    {edge('M317 250 C289 280 255 296 226 305')}
    <rect className="advance-diagram-node is-main" x="135" y="10" width="130" height="50" rx="9" />
    <text className="advance-diagram-title" x="200" y="32">Research brief</text><text className="advance-diagram-note" x="200" y="48">goal + questions</text>
    <rect className="advance-diagram-node is-router" x="139" y="94" width="122" height="55" rx="10" />
    <text className="advance-diagram-title" x="200" y="118">Coordinator</text><text className="advance-diagram-note" x="200" y="134">assign roles</text>
    <rect className="advance-diagram-node" x="16" y="187" width="132" height="63" rx="10" />
    <text className="advance-diagram-title" x="82" y="212">Web researcher</text><text className="advance-diagram-note" x="82" y="229">find evidence</text>
    <rect className="advance-diagram-node" x="134" y="184" width="132" height="63" rx="10" />
    <text className="advance-diagram-title" x="200" y="209">Data analyst</text><text className="advance-diagram-note" x="200" y="226">compare signals</text>
    <rect className="advance-diagram-node" x="252" y="187" width="132" height="63" rx="10" />
    <text className="advance-diagram-title" x="318" y="212">Fact checker</text><text className="advance-diagram-note" x="318" y="229">verify claims</text>
    <rect className="advance-diagram-node is-tool" x="144" y="299" width="112" height="49" rx="9" />
    <text className="advance-diagram-title" x="200" y="320">Synthesis</text><text className="advance-diagram-note" x="200" y="336">review + report</text>
    <text className="advance-diagram-edge-label" x="200" y="274">parallel findings</text>
  </svg>;

  if (visual === 'interview-levels') return <svg className="advance-diagram advance-diagram-interview-levels" viewBox="0 0 400 360" role="img" aria-label="AI Interview preview with three customized difficulty levels: Early career, Mid-level, and Senior, each with its own question set">
    <rect className="advance-launch-card" x="40" y="32" width="320" height="296" rx="18" />
    <rect className="advance-launch-chip" x="62" y="52" width="146" height="24" rx="12" />
    <circle className="advance-launch-dot" cx="77" cy="64" r="3" />
    <text className="advance-launch-chip-text" x="89" y="68">AI INTERVIEW</text>
    <text className="advance-launch-title" x="62" y="111">Pick your level</text>
    <text className="advance-launch-subtitle" x="62" y="132">Questions tuned for each stage.</text>
    <path className="advance-launch-divider" d="M62 151 H338" />
    <circle className="advance-launch-index" cx="77" cy="176" r="11" /><text className="advance-launch-number" x="77" y="179">01</text>
    <text className="advance-launch-session" x="98" y="180">Early career</text>
    <path className="advance-launch-arrow" d="M321 173 l5 4 -5 4" />
    <path className="advance-launch-divider" d="M62 198 H338" />
    <circle className="advance-launch-index" cx="77" cy="220" r="11" /><text className="advance-launch-number" x="77" y="223">02</text>
    <text className="advance-launch-session" x="98" y="224">Mid-level</text>
    <path className="advance-launch-arrow" d="M321 217 l5 4 -5 4" />
    <path className="advance-launch-divider" d="M62 242 H338" />
    <circle className="advance-launch-index" cx="77" cy="264" r="11" /><text className="advance-launch-number" x="77" y="267">03</text>
    <text className="advance-launch-session" x="98" y="268">Senior</text>
    <path className="advance-launch-arrow" d="M321 261 l5 4 -5 4" />
    <rect className="advance-launch-button" x="62" y="288" width="276" height="28" rx="7" />
    <text className="advance-launch-button-text" x="200" y="306">THREE LEVELS · YOUR CHOICE</text>
  </svg>;

  return <svg className="advance-diagram advance-diagram-launch" viewBox="0 0 400 360" role="img" aria-label="Advance Track curriculum: AI workflows with tool calling, Agentic RAG plus MCP, and a multi-agent research capstone">
    <rect className="advance-launch-card" x="40" y="32" width="320" height="258" rx="18" />
    <rect className="advance-launch-chip" x="62" y="52" width="124" height="24" rx="12" />
    <circle className="advance-launch-dot" cx="77" cy="64" r="3" />
    <text className="advance-launch-chip-text" x="89" y="68">ADVANCE TRACK</text>
    <text className="advance-launch-title" x="62" y="111">Course sessions</text>
    <path className="advance-launch-divider" d="M62 151 H338" />
    <circle className="advance-launch-index" cx="77" cy="176" r="11" /><text className="advance-launch-number" x="77" y="179">01</text>
    <text className="advance-launch-session" x="98" y="180">AI workflows with tool calling</text>
    <path className="advance-launch-divider" d="M62 198 H338" />
    <circle className="advance-launch-index" cx="77" cy="220" r="11" /><text className="advance-launch-number" x="77" y="223">02</text>
    <text className="advance-launch-session" x="98" y="224">Agentic RAG + MCP</text>
    <path className="advance-launch-divider" d="M62 242 H338" />
    <circle className="advance-launch-index" cx="77" cy="264" r="11" /><text className="advance-launch-number" x="77" y="267">03</text>
    <text className="advance-launch-session" x="98" y="268">Multi-agent research capstone</text>
  </svg>;
}

export function AdvanceTrackPreview({ userId, progress, total, joinedWaitlist, dismissedPreview, priceOverride }: {
  userId: number;
  progress: number;
  total: number;
  joinedWaitlist: boolean;
  dismissedPreview: boolean;
  priceOverride: number | null;
}) {
  const [open, setOpen] = useState(false);
  const [index, setIndex] = useState(0);
  const [canAdvance, setCanAdvance] = useState(false);
  const [joined, setJoined] = useState(joinedWaitlist);
  const [joinNotice, setJoinNotice] = useState('');
  const [joining, startJoinTransition] = useTransition();
  const triggerButton = useRef<HTMLButtonElement>(null);
  const nextButton = useRef<HTMLButtonElement>(null);
  const joinButton = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDivElement>(null);
  const touchStart = useRef<{ x: number; y: number } | null>(null);
  const storageKey = `advance-track-preview:v1:${userId}`;
  const isFinalSlide = index === previewSlides.length - 1;

  useEffect(() => {
    if (window.location.hash === '#advance-preview') {
      openPreview();
      window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
      return;
    }
    if (dismissedPreview) return;

    let dismissedInBrowser = false;
    try {
      dismissedInBrowser = window.localStorage.getItem(storageKey) === 'dismissed';
    } catch {
      // The account preference also works when browser storage is unavailable.
    }

    if (dismissedInBrowser) {
      startTransition(async () => {
        await dismissAdvancePreview().catch(() => false);
      });
    } else {
      setOpen(true);
    }
  }, [dismissedPreview, storageKey]);

  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      if (!event.repeat) closePreview();
    }
    if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
      event.preventDefault();
      if (!event.repeat) moveSlide(event.key === 'ArrowRight' ? 1 : -1);
    }
    if (event.key === 'Tab' && dialog.current) {
      const focusable = dialog.current.querySelectorAll<HTMLElement>('button:not(:disabled), [tabindex="0"]');
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;
      if (!dialog.current.contains(active) || (event.shiftKey ? active === first : active === last)) {
        event.preventDefault();
        (event.shiftKey ? last : first)?.focus();
      }
    }
  });

  useEffect(() => {
    if (!open) return;
    const previousFocus = document.activeElement as HTMLElement | null;
    const trigger = triggerButton.current;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKeyDown);

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previousOverflow;
      const restoreFocus = previousFocus?.isConnected && previousFocus !== document.body ? previousFocus : trigger;
      restoreFocus?.focus({ preventScroll: true });
    };
  }, [open]);

  useEffect(() => {
    if (!open || isFinalSlide) return;
    const timer = window.setTimeout(() => setCanAdvance(true), PREVIEW_READ_DURATION_MS);
    return () => window.clearTimeout(timer);
  }, [open, index, isFinalSlide]);

  useEffect(() => {
    if (!open) return;
    if (isFinalSlide) joinButton.current?.focus();
    else nextButton.current?.focus();
  }, [open, index, isFinalSlide]);

  function closePreview() {
    if (!isFinalSlide) return;
    try {
      window.localStorage.setItem(storageKey, 'dismissed');
    } catch {
      // The server action still records the account preference.
    }
    setOpen(false);
    if (!dismissedPreview) {
      startTransition(async () => {
        await dismissAdvancePreview().catch(() => false);
      });
    }
  }

  function openPreview() {
    setIndex(0);
    setCanAdvance(false);
    setOpen(true);
  }

  function moveSlide(direction: -1 | 1) {
    if (direction === 1 && (!canAdvance || isFinalSlide)) return;
    if (direction === -1 && index === 0) return;
    setCanAdvance(false);
    setIndex(index + direction);
  }

  function onTouchEnd(event: TouchEvent<HTMLDivElement>) {
    const start = touchStart.current;
    touchStart.current = null;
    const touch = event.changedTouches[0];
    if (!start || !touch) return;
    const deltaX = touch.clientX - start.x;
    if (Math.abs(deltaX) < 48 || Math.abs(deltaX) <= Math.abs(touch.clientY - start.y)) return;
    moveSlide(deltaX < 0 ? 1 : -1);
  }

  function joinWaitlist() {
    if (joined || joining) return;
    startJoinTransition(async () => {
      const success = await joinAdvanceWaitlist().catch(() => false);
      setJoined(success);
      setJoinNotice(success ? 'You’re on the waitlist.' : 'We couldn’t add you to the waitlist. Try again later.');
    });
  }

  const slide = previewSlides[index];
  const clampedProgress = Math.max(0, Math.min(100, progress));

  return <>
    <button
      id="advance-preview"
      ref={triggerButton}
      type="button"
      className="track-card track-card-upcoming advance-preview-trigger reference-track-card"
      onClick={openPreview}
      aria-haspopup="dialog"
      aria-expanded={open}
      aria-controls="advance-preview-dialog"
    >
      <span className="track-design-top"><span className="track-icon"><Sparkles size={20} strokeWidth={1.8} aria-hidden="true" /></span><span className="track-status track-status-muted">Up next</span></span>
      <span className="track-design-body">
        <span className="track-kicker">YOUR NEXT TRACK</span>
        <span className="track-title">Advance track</span>
        <span className="track-description">{`${total} sessions on AI workflows with tool calling, Agentic RAG + MCP, and multi-agent research.`}</span>
      </span>
      <span className="track-design-footer"><span className="track-footer-note">In development<br />{clampedProgress}% complete</span><span className="track-preview-action">Explore preview <ArrowRight size={14} aria-hidden="true" /></span></span>
    </button>

    {open && <div className="advance-preview-overlay">
      <div
        id="advance-preview-dialog"
        className="advance-preview-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="Advance track course preview"
        aria-describedby="advance-preview-slide-title advance-preview-slide-body"
        ref={dialog}
        style={{ '--advance-preview-read-duration': `${PREVIEW_READ_DURATION_MS}ms` } as CSSProperties}
      >
        <div className="advance-preview-main">
          <section className={`advance-preview-slide advance-preview-slide-${slide.visual}`}>
            <header className="advance-preview-header">
              <p className="advance-preview-kicker">ADVANCE TRACK <span>·</span> COURSE PREVIEW</p>
              {isFinalSlide && <button type="button" className="advance-preview-close" aria-label="Close Advance track preview" onClick={closePreview}><X size={19} aria-hidden="true" /></button>}
            </header>
            <div
              className="advance-preview-stage"
              key={slide.visual}
              tabIndex={0}
              role="group"
              aria-labelledby="advance-preview-slide-title"
              onTouchStart={(event) => {
                const touch = event.touches[0];
                touchStart.current = { x: touch.clientX, y: touch.clientY };
              }}
              onTouchEnd={onTouchEnd}
              onTouchCancel={() => { touchStart.current = null; }}
            >
              <div className="advance-preview-slide-copy">
                <p className="advance-preview-slide-kicker"><span aria-hidden="true">{String(index + 1).padStart(2, '0')}</span>{slide.kicker}</p>
                <h3 id="advance-preview-slide-title">{slide.title}</h3>
                <p id="advance-preview-slide-body">{slide.body}</p>
                {isFinalSlide && <div className="advance-preview-waitlist">
                  <p className="advance-preview-price">
                    <strong>{formatPrice.format(priceOverride ?? 1500)}</strong>
                    {priceOverride === null && <s>{formatPrice.format(1999)}</s>}
                    <span>{priceOverride === null ? 'Flat price for existing students' : 'Your flat price'}</span>
                  </p>
                  <p className="advance-preview-start-date"><CalendarDays size={15} aria-hidden="true" /> Starts the first week of January 2027</p>
                  <button ref={joinButton} type="button" className="advance-preview-join" onClick={joinWaitlist} aria-disabled={joined || joining}>
                    {joined ? 'You’re on the waitlist' : joining ? 'Joining…' : 'Join the waitlist'} {!joined && <ArrowRight size={16} aria-hidden="true" />}
                  </button>
                  {joinNotice && <p className="advance-preview-fine" role="status">{joinNotice}</p>}
                  <p className="advance-preview-fine">One launch update with enrollment details.</p>
                </div>}
              </div>
              <div className="advance-preview-art"><SessionDiagram visual={slide.visual} /></div>
            </div>
            <footer className="advance-preview-footer">
              <div className="advance-preview-dots" aria-hidden="true">
                {previewSlides.map((item, slideIndex) => <span key={item.visual} className={slideIndex === index ? 'is-active' : ''} />)}
              </div>
              <div className="sr-only" role="status">
                {`Slide ${index + 1} of ${previewSlides.length}. ${slide.title}. ${slide.body}`}
              </div>
              <span className="sr-only" role="status">{canAdvance && !isFinalSlide ? 'Next is available.' : ''}</span>
              <div className="advance-preview-controls">
                <button type="button" className="advance-preview-back" onClick={() => moveSlide(-1)} disabled={index === 0}><ArrowLeft size={15} aria-hidden="true" /> Back</button>
                {!isFinalSlide && <>
                  {!canAdvance && <span id="advance-preview-read-delay" className="sr-only">Next is available after three seconds.</span>}
                  <button ref={nextButton} type="button" className="advance-preview-next" aria-disabled={!canAdvance} aria-describedby={canAdvance ? undefined : 'advance-preview-read-delay'} onClick={() => moveSlide(1)}>
                    {!canAdvance && <span key={index} className="advance-preview-next-loader" aria-hidden="true" />}
                    Next <ArrowRight size={15} aria-hidden="true" />
                  </button>
                </>}
              </div>
            </footer>
          </section>
        </div>
      </div>
    </div>}
  </>;
}
