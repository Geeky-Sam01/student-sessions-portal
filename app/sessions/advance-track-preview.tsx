'use client';

import { useEffect, useRef, useState, useTransition, type TouchEvent } from 'react';
import { ArrowLeft, ArrowRight, CalendarDays, LockKeyhole, Sparkles, X } from 'lucide-react';
import { joinAdvanceWaitlist } from './actions';

const previewSlides = [
  {
    kicker: 'Session one · Make AI workflows useful',
    title: 'From prompts to dependable workflows',
    body: 'Connect model calls, tools, and structured outputs into a repeatable workflow. Learn where to add checks so a promising demo can become something you can rely on.',
    visual: 'workflow',
  },
  {
    kicker: 'Session two · Agentic RAG',
    title: 'Give answers the right context',
    body: 'Go beyond basic search and retrieval. Explore how an AI system can decide what to look up, gather supporting context, and ground a useful answer in your knowledge base.',
    visual: 'context',
  },
  {
    kicker: 'Session three · Multi-agent research',
    title: 'Coordinate agents around a real task',
    body: 'Break a research task into focused roles, let agents work in parallel, and bring their findings together. Learn how to review the result and keep the process understandable.',
    visual: 'agents',
  },
  {
    kicker: 'AI Interview · Practise at your level',
    title: 'Walk in ready for the conversation',
    body: 'Meet Maya for a live voice mock interview. Choose Early career, Mid-level, or Senior — each level has its own admin-tuned question set, so the difficulty and follow-ups match where you are.',
    visual: 'interview-levels',
  },
  {
    kicker: 'Get early access',
    title: 'Be the first one to enroll',
    body: 'Join the Advance Track wait-list for the launch date, full pricing, and first chance to reserve your place.',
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

  return <svg className="advance-diagram advance-diagram-launch" viewBox="0 0 400 360" role="img" aria-label="Advance Track enrollment preview with three sessions and an early access wait-list">
    <rect className="advance-launch-card" x="40" y="32" width="320" height="296" rx="18" />
    <rect className="advance-launch-chip" x="62" y="52" width="124" height="24" rx="12" />
    <circle className="advance-launch-dot" cx="77" cy="64" r="3" />
    <text className="advance-launch-chip-text" x="89" y="68">ADVANCE TRACK</text>
    <text className="advance-launch-title" x="62" y="111">Enrollment opens soon</text>
    <text className="advance-launch-subtitle" x="62" y="132">Be first to hear when the course is ready.</text>
    <path className="advance-launch-divider" d="M62 151 H338" />
    <circle className="advance-launch-index" cx="77" cy="176" r="11" /><text className="advance-launch-number" x="77" y="179">01</text>
    <text className="advance-launch-session" x="98" y="180">AI workflows</text>
    <path className="advance-launch-arrow" d="M321 173 l5 4 -5 4" />
    <path className="advance-launch-divider" d="M62 198 H338" />
    <circle className="advance-launch-index" cx="77" cy="220" r="11" /><text className="advance-launch-number" x="77" y="223">02</text>
    <text className="advance-launch-session" x="98" y="224">Agentic RAG</text>
    <path className="advance-launch-arrow" d="M321 217 l5 4 -5 4" />
    <path className="advance-launch-divider" d="M62 242 H338" />
    <circle className="advance-launch-index" cx="77" cy="264" r="11" /><text className="advance-launch-number" x="77" y="267">03</text>
    <text className="advance-launch-session" x="98" y="268">Multi-agent research</text>
    <path className="advance-launch-arrow" d="M321 261 l5 4 -5 4" />
    <rect className="advance-launch-button" x="62" y="288" width="276" height="28" rx="7" />
    <text className="advance-launch-button-text" x="200" y="306">JOIN THE WAIT-LIST</text>
    <path className="advance-launch-button-arrow" d="M291 302 h12 m-4 -4 4 4 -4 4" />
  </svg>;
}

export function AdvanceTrackPreview({ userId, progress, total, joinedWaitlist }: { userId: number; progress: number; total: number; joinedWaitlist: boolean }) {
  const [open, setOpen] = useState(false);
  const [index, setIndex] = useState(0);
  const [joined, setJoined] = useState(joinedWaitlist);
  const [joinNotice, setJoinNotice] = useState('');
  const [pending, startTransition] = useTransition();
  const closeButton = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDivElement>(null);
  const touchStartX = useRef<number | null>(null);
  const storageKey = `advance-track-preview:v1:${userId}`;

  useEffect(() => {
    try {
      if (window.localStorage.getItem(storageKey) !== 'dismissed') setOpen(true);
    } catch {
      setOpen(true);
    }
  }, [storageKey]);

  useEffect(() => {
    if (!open) return;
    const previousFocus = document.activeElement as HTMLElement | null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeButton.current?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        closePreview();
        return;
      }
      if (event.key === 'ArrowRight' && !(event.target instanceof HTMLInputElement)) {
        event.preventDefault();
        setIndex((current) => Math.min(previewSlides.length - 1, current + 1));
      }
      if (event.key === 'ArrowLeft' && !(event.target instanceof HTMLInputElement)) {
        event.preventDefault();
        setIndex((current) => Math.max(0, current - 1));
      }
      if (event.key === 'Tab' && dialog.current) {
        const focusable = Array.from(dialog.current.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled)'));
        if (!focusable.length) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previousOverflow;
      previousFocus?.focus();
    };
  }, [open]);

  function closePreview() {
    try {
      window.localStorage.setItem(storageKey, 'dismissed');
    } catch {
      // The popup still closes when browser storage is unavailable.
    }
    setOpen(false);
  }

  function openPreview() {
    setIndex(0);
    setOpen(true);
  }

  function onTouchEnd(event: TouchEvent<HTMLDivElement>) {
    const start = touchStartX.current;
    touchStartX.current = null;
    if (start === null) return;
    const delta = event.changedTouches[0].clientX - start;
    if (Math.abs(delta) < 48) return;
    setIndex((current) => Math.max(0, Math.min(previewSlides.length - 1, current + (delta < 0 ? 1 : -1))));
  }

  function joinWaitlist() {
    startTransition(async () => {
      const success = await joinAdvanceWaitlist();
      setJoined(success);
      setJoinNotice(success ? '' : 'The wait-list is currently closed.');
    });
  }

  const slide = previewSlides[index];
  const clampedProgress = Math.max(0, Math.min(100, progress));

  return <>
    <button
      type="button"
      className="track-card track-card-upcoming advance-preview-trigger"
      onClick={openPreview}
      aria-haspopup="dialog"
      aria-expanded={open}
      aria-controls="advance-preview-dialog"
    >
      <span className="track-icon"><Sparkles size={20} strokeWidth={1.8} aria-hidden="true" /></span>
      <span className="track-copy">
        <span className="track-kicker">YOUR NEXT TRACK</span>
        <span className="track-title">Advance track</span>
        <span className="track-description">{`A deeper ${total}-session track covering AI workflows, Agentic RAG, and multi-agent research.`}</span>
        <span className="track-progress-label">In progress <span>{clampedProgress}%</span></span>
        <span className="track-progress-track" role="progressbar" aria-label="Advance track development progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={clampedProgress}>
          <span className="track-progress-fill" style={{ width: `${clampedProgress}%` }} />
        </span>
      </span>
      <span className="coming-soon-badge">Explore preview</span>
    </button>

    {open && <div className="advance-preview-overlay" onMouseDown={(event) => { if (event.target === event.currentTarget) closePreview(); }}>
      <div
        id="advance-preview-dialog"
        className="advance-preview-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="Advance track course preview"
        ref={dialog}
      >
        <div className="advance-preview-main" onTouchStart={(event) => { touchStartX.current = event.touches[0].clientX; }} onTouchEnd={onTouchEnd}>
          <section className={`advance-preview-slide advance-preview-slide-${slide.visual}`} aria-live="polite">
            <header className="advance-preview-header">
              <p className="advance-preview-kicker">ADVANCE TRACK <span>·</span> COURSE PREVIEW</p>
              <button ref={closeButton} type="button" className="advance-preview-close" aria-label="Close Advance track preview" onClick={closePreview}><X size={19} /></button>
            </header>
            <div className="advance-preview-slide-copy">
              <p className="advance-preview-slide-kicker"><span>{String(index + 1).padStart(2, '0')}</span>{slide.kicker}</p>
              <h3>{slide.title}</h3>
              <p>{slide.body}</p>
              {index === previewSlides.length - 1 && <div className="advance-preview-waitlist">
                <p className="advance-preview-start-date"><CalendarDays size={15} aria-hidden="true" /> Starts the first week of January 2027</p>
                <button type="button" className="advance-preview-join" onClick={joinWaitlist} disabled={joined || pending}>{joined ? 'You’re on the wait-list' : pending ? 'Joining…' : 'Join the wait-list'} <ArrowRight size={16} aria-hidden="true" /></button>
                {joinNotice && <p className="advance-preview-fine" role="status">{joinNotice}</p>}
                <p className="advance-preview-fine">One launch update, plus enrollment details. No spam.</p>
              </div>}
            </div>
            <div className="advance-preview-art"><SessionDiagram visual={slide.visual} /></div>
            <div className="advance-preview-dots" aria-label="Preview slides">
              {previewSlides.map((item, slideIndex) => <button key={item.visual} type="button" className={slideIndex === index ? 'is-active' : ''} aria-label={`Go to slide ${slideIndex + 1}: ${item.kicker}`} aria-current={slideIndex === index ? 'step' : undefined} onClick={() => setIndex(slideIndex)} />)}
            </div>
            <div className="advance-preview-controls">
              <button type="button" className="advance-preview-back" onClick={() => setIndex((current) => Math.max(0, current - 1))} disabled={index === 0}><ArrowLeft size={15} aria-hidden="true" /> Back</button>
              {index < previewSlides.length - 1 && <button type="button" className="advance-preview-next" onClick={() => setIndex((current) => Math.min(previewSlides.length - 1, current + 1))}>Next <ArrowRight size={15} aria-hidden="true" /></button>}
            </div>
          </section>
        </div>
      </div>
    </div>}
  </>;
}
