import { useEffect, useMemo, useRef, useState } from 'react';
import type { SettlementWorkspace } from '../../types/settlement';
import {
  ONBOARDING_TOUR_STEPS,
  PAGE_GUIDES,
  PLATFORM_FEATURES,
  answerAssistantQuery,
  askGeminiAssistant,
  getStoredGeminiKey,
  hasGeminiKey,
  searchPlatformFeatures,
  setStoredGeminiKey,
  type AssistantAction,
  type AssistantReply,
  type AssistantTabId,
} from '../../services/platformAssistant';
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Compass,
  HelpCircle,
  KeyRound,
  MessageSquare,
  Search,
  Send,
  Sparkles,
  X,
} from 'lucide-react';
import '../../assistant.css';

interface ChatMessage {
  id: string;
  sender: 'user' | 'assistant';
  text?: string;
  reply?: AssistantReply;
}

const STARTER_PROMPTS = [
  'How do I start as a first-time user?',
  'Who are the top performing providers & titles?',
  'How does the KES 1,000 payment threshold work?',
  'How many unassigned titles need reconciliation?',
  'Compare Movies vs Series vs Shorts in Analytics',
  'How do I generate & download a provider PDF statement?',
];

export function PlatformAssistant({
  workspace,
  currentTab,
  onNavigate,
  onSelectProvider,
  onTriggerUpload,
  externalOpen,
  onExternalOpenHandled,
}: {
  workspace: SettlementWorkspace;
  currentTab: AssistantTabId;
  onNavigate: (tab: AssistantTabId) => void;
  onSelectProvider: (providerId: string) => void;
  onTriggerUpload?: () => void;
  externalOpen?: 'chat' | 'tour' | 'directory' | null;
  onExternalOpenHandled?: () => void;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [mode, setMode] = useState<'chat' | 'tour' | 'directory'>('chat');
  const [tourIndex, setTourIndex] = useState(0);
  const [inputValue, setInputValue] = useState('');
  const [isThinking, setIsThinking] = useState(false);
  const [showKeyConfig, setShowKeyConfig] = useState(false);
  const [geminiKeyInput, setGeminiKeyInput] = useState(() => getStoredGeminiKey());
  const [geminiConnected, setGeminiConnected] = useState(() => hasGeminiKey());
  const [directoryQuery, setDirectoryQuery] = useState('');
  const [directoryCategory, setDirectoryCategory] = useState<'all' | 'workflow' | 'analytics' | 'payments' | 'admin'>('all');
  const chatEndRef = useRef<HTMLDivElement>(null);
  const chatBodyRef = useRef<HTMLDivElement>(null);
  const inputFieldRef = useRef<HTMLInputElement>(null);

  const initialReply = useMemo(
    () => answerAssistantQuery('how do i start as a first time user', workspace, currentTab),
    [workspace, currentTab]
  );

  const [messages, setMessages] = useState<ChatMessage[]>(() => [
    {
      id: 'welcome-msg',
      sender: 'assistant',
      reply: initialReply,
    },
  ]);

  useEffect(() => {
    if (externalOpen) {
      setIsOpen(true);
      setMode(externalOpen);
      if (externalOpen === 'tour') {
        const step = ONBOARDING_TOUR_STEPS[tourIndex];
        if (step) onNavigate(step.tab);
      }
      onExternalOpenHandled?.();
    }
  }, [externalOpen, onExternalOpenHandled, onNavigate, tourIndex]);

  useEffect(() => {
    if (isOpen && mode === 'chat') {
      const timer = window.setTimeout(() => {
        if (chatEndRef.current && typeof chatEndRef.current.scrollIntoView === 'function') {
          chatEndRef.current.scrollIntoView({ behavior: 'smooth', block: 'end' });
        } else if (chatBodyRef.current) {
          chatBodyRef.current.scrollTop = chatBodyRef.current.scrollHeight;
        }
      }, 30);
      return () => window.clearTimeout(timer);
    }
  }, [messages, isThinking, isOpen, mode]);

  const currentGuide = PAGE_GUIDES[currentTab];
  const currentTourStep = ONBOARDING_TOUR_STEPS[tourIndex] ?? ONBOARDING_TOUR_STEPS[0];

  const filteredFeatures = useMemo(() => {
    const byQuery = searchPlatformFeatures(directoryQuery);
    if (directoryCategory === 'all') return byQuery;
    return byQuery.filter(item => item.category === directoryCategory);
  }, [directoryQuery, directoryCategory]);

  const executeAction = (action: AssistantAction) => {
    if (action.startTour) {
      setMode('tour');
      setTourIndex(0);
      onNavigate(ONBOARDING_TOUR_STEPS[0].tab);
      return;
    }
    if (action.triggerUpload && onTriggerUpload) {
      onTriggerUpload();
      return;
    }
    if (action.providerId !== undefined) {
      onSelectProvider(action.providerId);
    }
    if (action.tab) {
      onNavigate(action.tab);
    }
  };

  const saveGeminiKey = () => {
    const cleaned = geminiKeyInput.trim();
    setStoredGeminiKey(cleaned);
    setGeminiConnected(cleaned.length > 10);
    setShowKeyConfig(false);
    if (cleaned.length > 10) {
      setMode('chat');
      setMessages(prev => [
        ...prev,
        {
          id: `gemini-ready-${Date.now()}`,
          sender: 'assistant',
          reply: {
            id: `r-key-${Date.now()}`,
            headline: '✨ Google Gemini AI Connected!',
            body: 'Your Google Gemini API key is now active. Type any question below and click Ask to query Gemini with live context from your Baze workspace.',
            actions: [
              { label: 'Open Performance Analytics →', tab: 'analytics' },
            ],
            aiModel: 'Google Gemini',
          },
        },
      ]);
    }
  };

  const askQuestion = async (questionText?: string) => {
    const raw = questionText !== undefined ? questionText : (inputFieldRef.current?.value ?? inputValue);
    const trimmed = raw.trim();
    setMode('chat');
    if (!trimmed) {
      inputFieldRef.current?.focus();
      return;
    }
    const now = Date.now();
    setMessages(prev => [...prev, { id: `u-${now}`, sender: 'user', text: trimmed }]);
    setInputValue('');
    if (inputFieldRef.current) {
      inputFieldRef.current.value = '';
    }
    setIsThinking(true);
    try {
      const reply = await askGeminiAssistant(trimmed, workspace, currentTab);
      if (/^AIza[0-9A-Za-z_-]{30,}$/.test(trimmed)) {
        setGeminiKeyInput(trimmed);
        setGeminiConnected(true);
      }
      setMessages(prev => [...prev, { id: `a-${Date.now()}`, sender: 'assistant', reply }]);
    } finally {
      setIsThinking(false);
    }
  };

  const explainCurrentPage = () => {
    const guide = PAGE_GUIDES[currentTab];
    const reply: AssistantReply = {
      id: `page-guide-${Date.now()}`,
      headline: `Page Guide: ${guide.title}`,
      body: guide.purpose,
      bullets: guide.actions,
      actions: [
        ...(guide.nextStepTab && guide.nextStepLabel
          ? [{ label: guide.nextStepLabel, tab: guide.nextStepTab }]
          : []),
        { label: 'Start Full 8-Step Tour', startTour: true },
      ],
      aiModel: 'Platform Guide',
    };
    setMode('chat');
    setMessages(prev => [
      ...prev,
      { id: `u-page-${Date.now()}`, sender: 'user', text: `What can I do on ${guide.title}?` },
      { id: `a-page-${Date.now() + 1}`, sender: 'assistant', reply },
    ]);
  };

  const goToTourStep = (index: number) => {
    const clamped = Math.max(0, Math.min(ONBOARDING_TOUR_STEPS.length - 1, index));
    setTourIndex(clamped);
    onNavigate(ONBOARDING_TOUR_STEPS[clamped].tab);
  };

  return (
    <>
      {/* Floating Launcher Button */}
      <button
        type="button"
        className="baze-assistant-fab"
        aria-label={isOpen ? 'Close Baze Platform Guide' : 'Open Baze Platform Guide & Chatbot'}
        onClick={() => setIsOpen(open => !open)}
      >
        <span className="baze-assistant-fab-icon">
          {isOpen ? <X size={16} /> : <Sparkles size={16} />}
        </span>
        <span>{isOpen ? 'Close Guide' : 'Baze Guide & Tour'}</span>
        {!isOpen && <span className="baze-assistant-fab-badge">Gemini AI</span>}
      </button>

      {/* Assistant Window */}
      {isOpen && (
        <aside className="baze-assistant-window" aria-label="Baze Platform Assistant and Guide">
          {/* Header */}
          <div className="baze-assistant-header">
            <div className="baze-assistant-header-top">
              <div className="baze-assistant-brand">
                <div className="baze-assistant-avatar">B</div>
                <div>
                  <strong>Baze Platform Navigator</strong>
                  <span>
                    {geminiConnected ? '✨ Powered by Google Gemini AI' : 'Interactive Guide & Gemini AI Assistant'}
                  </span>
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <button
                  type="button"
                  className="baze-assistant-context-btn"
                  style={{
                    background: geminiConnected ? '#c9ef7a' : 'rgba(255,255,255,0.16)',
                    color: geminiConnected ? '#102e28' : '#fff',
                    borderColor: 'transparent',
                  }}
                  onClick={() => setShowKeyConfig(v => !v)}
                  title="Configure Google Gemini API Key"
                >
                  <KeyRound size={11} style={{ verticalAlign: 'middle', marginRight: 4 }} />
                  {geminiConnected ? 'Gemini Connected' : 'Connect Gemini Key'}
                </button>
                <button
                  type="button"
                  className="baze-assistant-close"
                  aria-label="Close assistant"
                  onClick={() => setIsOpen(false)}
                >
                  <X size={16} />
                </button>
              </div>
            </div>

            {showKeyConfig && (
              <div className="baze-gemini-key-bar">
                <input
                  type="password"
                  aria-label="Google Gemini API Key"
                  placeholder="Paste Google Gemini API key (AIzaSy…)"
                  value={geminiKeyInput}
                  onChange={e => setGeminiKeyInput(e.target.value)}
                />
                <button type="button" className="baze-gemini-save-btn" onClick={saveGeminiKey}>
                  Save Key
                </button>
              </div>
            )}

            <div className="baze-assistant-modes" role="tablist" aria-label="Assistant mode">
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'chat'}
                className={`baze-assistant-mode-btn ${mode === 'chat' ? 'active' : ''}`}
                onClick={() => {
                  setMode('chat');
                  window.setTimeout(() => inputFieldRef.current?.focus(), 20);
                }}
              >
                <MessageSquare size={13} />
                Ask Assistant
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'tour'}
                className={`baze-assistant-mode-btn ${mode === 'tour' ? 'active' : ''}`}
                onClick={() => {
                  setMode('tour');
                  onNavigate(currentTourStep.tab);
                }}
              >
                <Compass size={13} />
                Guided Tour ({tourIndex + 1}/{ONBOARDING_TOUR_STEPS.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'directory'}
                className={`baze-assistant-mode-btn ${mode === 'directory' ? 'active' : ''}`}
                onClick={() => setMode('directory')}
              >
                <BookOpen size={13} />
                All Features ({PLATFORM_FEATURES.length})
              </button>
            </div>
          </div>

          {/* Active Page Context Bar */}
          <div className="baze-assistant-context-bar">
            <span>
              Viewing: <strong>{currentGuide.title}</strong>
            </span>
            <button type="button" className="baze-assistant-context-btn" onClick={explainCurrentPage}>
              <HelpCircle size={11} style={{ verticalAlign: 'middle', marginRight: 4 }} />
              Explain this screen
            </button>
          </div>

          {/* ================================================================= */}
          {/* MODE 1: CONVERSATIONAL ASSISTANT */}
          {/* ================================================================= */}
          {mode === 'chat' && (
            <>
              <div className="baze-assistant-body" ref={chatBodyRef}>
                {messages.map(msg => (
                  <div key={msg.id} className={`baze-chat-msg ${msg.sender}`}>
                    {msg.sender === 'user' ? (
                      <div className="baze-chat-bubble">{msg.text}</div>
                    ) : msg.reply ? (
                      <>
                        <div className="baze-chat-bubble">
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                            <h4>{msg.reply.headline}</h4>
                            {msg.reply.aiModel && (
                              <span className="baze-feature-badge">
                                {msg.reply.aiModel === 'Google Gemini' ? '✨ Gemini AI' : msg.reply.aiModel}
                              </span>
                            )}
                          </div>
                          <p>{msg.reply.body}</p>
                          {msg.reply.bullets && msg.reply.bullets.length > 0 && (
                            <ul className="baze-chat-bullets">
                              {msg.reply.bullets.map((b, idx) => (
                                <li key={idx}>{b}</li>
                              ))}
                            </ul>
                          )}
                          {msg.reply.tip && <div className="baze-chat-tip">💡 {msg.reply.tip}</div>}
                        </div>

                        {msg.reply.actions.length > 0 && (
                          <div className="baze-chat-actions">
                            {msg.reply.actions.map((act, idx) => (
                              <button
                                key={idx}
                                type="button"
                                className="baze-chat-action-btn"
                                onClick={() => executeAction(act)}
                              >
                                {act.label}
                              </button>
                            ))}
                          </div>
                        )}
                      </>
                    ) : null}
                  </div>
                ))}

                {isThinking && (
                  <div className="baze-chat-msg assistant">
                    <div className="baze-chat-bubble">
                      <strong>✨ Analyzing workspace with Google Gemini…</strong>
                    </div>
                  </div>
                )}

                <div ref={chatEndRef} />
              </div>

              {/* Compact Quick Starter Strip (pinned above input, never obscures latest chat reply) */}
              <div className="baze-starter-strip">
                {STARTER_PROMPTS.map(prompt => (
                  <button
                    key={prompt}
                    type="button"
                    className="baze-starter-chip"
                    onClick={() => void askQuestion(prompt)}
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </>
          )}

          {/* ================================================================= */}
          {/* MODE 2: STEP-BY-STEP INTERACTIVE ONBOARDING TOUR */}
          {/* ================================================================= */}
          {mode === 'tour' && (
            <div className="baze-assistant-body">
              <div className="baze-tour-card">
                <div className="baze-tour-progress">
                  <span>
                    Step {currentTourStep.stepNumber} of {ONBOARDING_TOUR_STEPS.length}
                  </span>
                  <div className="baze-tour-dots" role="tablist" aria-label="Tour steps">
                    {ONBOARDING_TOUR_STEPS.map((s, idx) => (
                      <button
                        key={s.id}
                        type="button"
                        aria-label={`Jump to ${s.title}`}
                        className={`baze-tour-dot ${
                          idx === tourIndex ? 'active' : idx < tourIndex ? 'done' : ''
                        }`}
                        onClick={() => goToTourStep(idx)}
                      />
                    ))}
                  </div>
                </div>

                <span className="baze-tour-eyebrow">{currentTourStep.eyebrow}</span>
                <h3>{currentTourStep.title}</h3>
                <p className="baze-tour-desc">{currentTourStep.description}</p>

                <div className="baze-tour-checklist">
                  <strong style={{ fontSize: 11, color: '#173d2a' }}>
                    What to do on this screen:
                  </strong>
                  {currentTourStep.checklist.map((item, idx) => (
                    <div key={idx} className="baze-tour-check-item">
                      <CheckCircle2 size={14} />
                      <span>{item}</span>
                    </div>
                  ))}
                </div>

                <div className="baze-chat-tip">💡 {currentTourStep.proTip}</div>

                <div className="baze-chat-actions">
                  <button
                    type="button"
                    className="baze-chat-action-btn"
                    onClick={() => onNavigate(currentTourStep.tab)}
                  >
                    Open Screen: {PAGE_GUIDES[currentTourStep.tab].title} →
                  </button>
                </div>

                <div className="baze-tour-nav">
                  <button
                    type="button"
                    className="button secondary"
                    disabled={tourIndex === 0}
                    onClick={() => goToTourStep(tourIndex - 1)}
                  >
                    ← Previous Step
                  </button>
                  {tourIndex < ONBOARDING_TOUR_STEPS.length - 1 ? (
                    <button
                      type="button"
                      className="button primary"
                      onClick={() => goToTourStep(tourIndex + 1)}
                    >
                      Next Step →
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="button primary"
                      onClick={() => {
                        setMode('chat');
                        onNavigate('overview');
                      }}
                    >
                      Finish Tour ✓
                    </button>
                  )}
                </div>
              </div>

              {/* Full Tour Outline */}
              <div className="baze-tour-card" style={{ padding: 14 }}>
                <strong style={{ fontSize: 11, color: '#425b4c' }}>
                  Jump to any step in the workflow:
                </strong>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {ONBOARDING_TOUR_STEPS.map((step, idx) => (
                    <button
                      key={step.id}
                      type="button"
                      className="baze-chat-action-btn"
                      style={{
                        justifyContent: 'space-between',
                        background: idx === tourIndex ? '#edf5ef' : '#fff',
                        borderColor: idx === tourIndex ? '#1b5239' : '#d5e0d8',
                      }}
                      onClick={() => goToTourStep(idx)}
                    >
                      <span>{step.title}</span>
                      <ArrowRight size={12} />
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* ================================================================= */}
          {/* MODE 3: ALL PLATFORM FEATURES DIRECTORY & SEARCH */}
          {/* ================================================================= */}
          {mode === 'directory' && (
            <div className="baze-assistant-body">
              <div className="baze-directory-controls">
                <label className="baze-directory-search">
                  <Search size={14} color="#6c8073" />
                  <input
                    type="text"
                    aria-label="Search all platform features"
                    placeholder="Search features (e.g. threshold, movies, pdf, unassigned)…"
                    value={directoryQuery}
                    onChange={e => setDirectoryQuery(e.target.value)}
                  />
                </label>

                <div className="baze-directory-cats">
                  {(
                    [
                      ['all', 'All Features'],
                      ['workflow', 'Workflow'],
                      ['analytics', 'Analytics'],
                      ['payments', 'Payments & History'],
                      ['admin', 'Admin'],
                    ] as const
                  ).map(([catId, label]) => (
                    <button
                      key={catId}
                      type="button"
                      className={`baze-directory-cat-pill ${
                        directoryCategory === catId ? 'active' : ''
                      }`}
                      onClick={() => setDirectoryCategory(catId)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {filteredFeatures.length ? (
                filteredFeatures.map(feat => (
                  <div key={feat.id} className="baze-feature-card">
                    <div className="baze-feature-card-head">
                      <strong>{feat.title}</strong>
                      <span className="baze-feature-badge">{feat.categoryLabel}</span>
                    </div>
                    <p>{feat.summary}</p>
                    <ul className="baze-chat-bullets">
                      {feat.howToUse.map((step, i) => (
                        <li key={i}>{step}</li>
                      ))}
                    </ul>
                    <div className="baze-chat-actions" style={{ marginTop: 4 }}>
                      <button
                        type="button"
                        className="baze-chat-action-btn"
                        onClick={() => onNavigate(feat.tab)}
                      >
                        Go to {feat.title} →
                      </button>
                    </div>
                  </div>
                ))
              ) : (
                <div className="baze-feature-card">
                  <strong>No exact feature matches for "{directoryQuery}"</strong>
                  <p>Try searching for terms like "upload", "1000", "reconcile", "movies", or "statement".</p>
                </div>
              )}
            </div>
          )}

          {/* Always-accessible Ask Input Footer across all modes */}
          <form
            className="baze-assistant-footer"
            onSubmit={e => {
              e.preventDefault();
              askQuestion();
            }}
          >
            <input
              ref={inputFieldRef}
              type="text"
              aria-label="Ask Baze Assistant a question"
              placeholder="Ask about any provider, title, feature, or workflow…"
              value={inputValue}
              onChange={e => setInputValue(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  askQuestion();
                }
              }}
            />
            <button
              type="button"
              className="baze-assistant-send"
              onClick={() => askQuestion()}
            >
              <Send size={13} />
              Ask
            </button>
          </form>
        </aside>
      )}
    </>
  );
}
