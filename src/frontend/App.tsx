import { useState } from "react";
import { canSwitchToAuto, friendlyError, isRetryable } from "./utils/friendly-error";
import { privacyNote } from "./utils/privacy-note";
import { usePageContext } from "./hooks/usePageContext";
import { usePageWatcher } from "./hooks/usePageWatcher";
import {
    explainPage,
    shouldInitializeDeviceModel,
    type DeviceInitializationResult,
    type ModelSetupEvent,
} from "../ai/services/explanation.service";
import { initializeDeviceModel } from "../ai/models/gemini";
import type { AIRequest, AIResponse, AITask, Difficulty, InferenceMode } from "../core/types/ai";
import { Segmented } from "./components/common/Segmented";
import { TaskTabs } from "./components/common/TaskTabs";
import { AnswerCard } from "./components/chat/AnswerCard";

const LEVELS: { value: Difficulty; label: string }[] = [
    { value: "beginner", label: "Beginner" },
    { value: "intermediate", label: "Intermediate" },
    { value: "advanced", label: "Expert" },
];

const LANGUAGES = [
    "English",
    "Nepali",
    "Hindi",
    "Spanish",
    "French",
    "German",
    "Portuguese",
    "Chinese",
    "Japanese",
    "Korean",
    "Arabic",
    "Russian",
];

const MODES: { value: InferenceMode; label: string }[] = [
    { value: "auto", label: "Auto" },
    { value: "on-device", label: "On device" },
    { value: "cloud", label: "Cloud" },
];

const TASKS: Record<
    AITask,
    { tab: string; verb: string; working: string; emptyTitle: string; emptyBody: string }
> = {
    explain: {
        tab: "Explain",
        verb: "Explain",
        working: "Explaining",
        emptyTitle: "Highlight a passage to get it explained.",
        emptyBody:
            "Leave nothing selected to explain the whole page. Choose a level that matches what you already know.",
    },
    simplify: {
        tab: "Simplify",
        verb: "Simplify",
        working: "Simplifying",
        emptyTitle: "Highlight a hard paragraph to rewrite it in plainer language.",
        emptyBody: "Leave nothing selected to simplify the whole page.",
    },
    summarize: {
        tab: "Summarize",
        verb: "Summarize",
        working: "Summarizing",
        emptyTitle: "Get the main points of this page.",
        emptyBody: "Summarizes the whole page. To work on a passage, use Explain or Simplify.",
    },
    ask: {
        tab: "Ask",
        verb: "Ask",
        working: "Finding the answer",
        emptyTitle: "Ask a question about this page.",
        emptyBody: "Type it below. The answer uses the text of the page you're reading.",
    },
};

const TAB_LIST = (Object.keys(TASKS) as AITask[]).map((t) => ({
    value: t,
    label: TASKS[t].tab,
}));

// A result belongs to the page it was produced for.
interface Outcome {
    url: string;
    question: string | null;
    response?: AIResponse;
    error?: string;
    retryable?: boolean;
    offerAuto?: boolean;
}

export default function App() {
    const { context, error, loading, refresh } = usePageContext();
    usePageWatcher(refresh);

    const [task, setTask] = useState<AITask>("explain");
    const [difficulty, setDifficulty] = useState<Difficulty>("intermediate");
    const [mode, setMode] = useState<InferenceMode>("auto");
    const [question, setQuestion] = useState("");
    const [language, setLanguage] = useState("English");

    const [outcome, setOutcome] = useState<Outcome | null>(null);
    const [aiLoading, setAiLoading] = useState(false);
    const [modelSetup, setModelSetup] = useState<ModelSetupEvent | null>(null);

    // Only show a result while the user is still on the page it was made for.
    const current = outcome && outcome.url === context?.url ? outcome : null;

    const busy = loading || aiLoading;
    // On-device answers are English only.
    const effectiveLanguage = mode === "on-device" ? "English" : language;
    // Summarize always works on the whole page, so a selection is ignored for it.
    const hasSelection =
        task !== "summarize" && Boolean(context?.selectedText?.trim());
    const isAsk = task === "ask";
    const canRun = !busy && Boolean(context) && (!isAsk || question.trim().length > 0);

    // Summarize always uses the full page; other tasks use the page only without a selection.
    const needsWholePage = task === "summarize" || !hasSelection;
    const showOnDeviceHint = mode === "on-device" && needsWholePage;

    function selectTask(next: AITask) {
        if (busy) return;
        setTask(next);
        setOutcome(null);
    }

    async function handleRun(runMode: InferenceMode = mode) {
        const q = question.trim();
        if (isAsk && !q) return;

        // Capture the request parameters used by both preflight and inference.
        const requestBase = {
            task,
            difficulty,
            inferenceMode: runMode,
            language: runMode === "on-device" ? "English" : language,
            ...(isAsk ? { question: q } : {}),
        };

        setAiLoading(true);
        setModelSetup(null);
        setOutcome(null);

        let pageUrl: string | null = context?.url ?? null;
        let deviceInitialization:
            | Promise<DeviceInitializationResult>
            | undefined;

        // Start local model initialization during the click interaction,
        // before the asynchronous page refresh.
        if (runMode !== "cloud") {
            let shouldInitialize = false;

            if (context) {
                try {
                    const preflightRequest: AIRequest = {
                        ...requestBase,
                        context,
                    };

                    shouldInitialize =
                        shouldInitializeDeviceModel(preflightRequest);
                } catch {
                    // The refreshed context will be validated by explainPage().
                    // Do not initialize based on invalid cached context.
                }
            }

            if (shouldInitialize) {
                setModelSetup({ status: "preparing" });

                deviceInitialization = initializeDeviceModel(
                    (progress) => {
                        setModelSetup({
                            status: "downloading",
                            progress,
                        });
                    },
                    runMode === "on-device" ? "on-device" : "auto"
                ).then(
                    (): DeviceInitializationResult => ({ ok: true }),
                    (error): DeviceInitializationResult => ({
                        ok: false,
                        error,
                    })
                );
            } else {
                // If refreshed context later becomes eligible for local
                // inference, do not attempt a late initialization without
                // the original user interaction.
                deviceInitialization = Promise.resolve({
                    ok: false,
                    error: new Error(
                        "Device initialization was not started during the user interaction."
                    ),
                });
            }
        }

        try {
            // Re-read so the latest selection is included.
            const pageContext = await refresh();
            if (!pageContext) return;
            pageUrl = pageContext.url;

            const response = await explainPage({
                ...requestBase,
                context: pageContext,
            }, setModelSetup, deviceInitialization);

            setOutcome({
                url: pageUrl,
                question: isAsk ? q : null,
                response,
            });
        } catch (e) {
            console.error(`PagePilot ${task} failed:`, e);

            if (pageUrl) {
                setOutcome({
                    url: pageUrl,
                    question: null,
                    error: friendlyError(e, runMode),
                    retryable: isRetryable(e),
                    offerAuto: canSwitchToAuto(e, runMode),
                });
            }
        } finally {
            setAiLoading(false);
        }
    }

    const buttonLabel = aiLoading
        ? TASKS[task].working
        : isAsk
            ? "Ask"
            : `${TASKS[task].verb} ${hasSelection ? "selection" : "page"}`;

    return (
        <div className="flex h-screen flex-col bg-canvas text-sm text-ink">
            <header className="flex items-center gap-2 bg-paper px-4 pb-1 pt-3">
                <img src="/icon.png" alt="" className="size-6 rounded" />
                <h1 className="text-[15px] font-semibold tracking-tight">PagePilot</h1>
            </header>

            <TaskTabs value={task} tabs={TAB_LIST} onChange={selectTask} disabled={busy} />

            <main className="flex-1 space-y-5 overflow-y-auto px-4 py-4">
                {/* Current page */}
                {context && (
                    <section aria-label="Current page">
                        <div className="flex items-baseline justify-between gap-3">
                            <p className="truncate text-xs text-muted">{context.domain}</p>
                            <button
                                onClick={() => refresh()}
                                disabled={busy}
                                className="shrink-0 text-xs font-medium text-muted underline-offset-2 hover:text-ink hover:underline focus-visible:outline-2 focus-visible:outline-ink disabled:opacity-50"
                            >
                                {loading ? "Reading" : "Refresh"}
                            </button>
                        </div>

                        <h2 className="mt-1 line-clamp-3 font-serif text-lg font-medium leading-snug">
                            {context.title}
                        </h2>
                        <p className="mt-1 text-xs text-muted">
                            {context.headings.length} sections,{" "}
                            {context.content.length.toLocaleString()} characters read
                        </p>

                        {context.truncated && (
                            <p className="mt-2 text-xs text-warn">
                                Long page. PagePilot read the first{" "}
                                {context.content.length.toLocaleString()} characters.
                            </p>
                        )}

                        {context.content.length < 300 && (
                            <p className="mt-2 text-xs text-warn">
                                PagePilot found very little text on this page. Answers may be
                                limited.
                            </p>
                        )}

                        {hasSelection ? (
                            <div className="mt-4">
                                <p className="mb-1 text-xs font-medium text-muted">
                                    Selected text
                                </p>
                                <p className="line-clamp-4 font-serif text-[15px] leading-relaxed">
                                    <mark className="box-decoration-clone rounded-sm bg-mark/70 px-0.5 text-ink">
                                        {context.selectedText}
                                    </mark>
                                </p>
                            </div>
                        ) : (
                            <p className="mt-4 text-xs text-muted">
                                {task === "summarize"
                                    ? "Summarize always uses the whole page."
                                    : "Nothing selected. PagePilot will use the whole page."}
                            </p>
                        )}
                    </section>
                )}

                {/* Page could not be read */}
                {error && (
                    <div
                        role="alert"
                        className="rounded-md border-l-2 border-danger bg-paper p-3 ring-1 ring-line"
                    >
                        <p className="font-medium">PagePilot can't read this page</p>
                        <p className="mt-1 text-muted">
                            Browser pages, the Chrome Web Store and PDFs can't be read. On
                            other pages, reload the tab and check again.
                        </p>
                        <button
                            onClick={() => refresh()}
                            disabled={busy}
                            className="mt-2 text-xs font-medium underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-ink disabled:opacity-50"
                        >
                            Check again
                        </button>
                    </div>
                )}

                {/* Request failed */}
                {current?.error && (
                    <div
                        role="alert"
                        className="rounded-md border-l-2 border-danger bg-paper p-3 ring-1 ring-line"
                    >
                        <p className="font-medium">Couldn't get a response</p>
                        <p className="mt-1 text-muted">{current.error}</p>
                        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
                            {current.offerAuto && (
                                <button
                                    onClick={() => {
                                        setMode("auto");
                                        void handleRun("auto");
                                    }}
                                    disabled={!canRun}
                                    className="text-xs font-medium underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-ink disabled:opacity-50"
                                >
                                    Switch to Auto and run again
                                </button>
                            )}
                            {current.retryable && (
                                <button
                                    onClick={() => void handleRun()}
                                    disabled={!canRun}
                                    className="text-xs font-medium underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-ink disabled:opacity-50"
                                >
                                    Try again
                                </button>
                            )}
                        </div>
                    </div>
                )}

                {/* Loading */}
                <div aria-live="polite">
                    {aiLoading && (
                        <div className="space-y-3">
                            {modelSetup && (
                                <div
                                    role="status"
                                    className="space-y-2 rounded-lg bg-paper p-3 ring-1 ring-line"
                                >
                                    <p className="text-xs font-medium text-muted">
                                        {modelSetup.status === "preparing" &&
                                            "Preparing on-device AI…"}
                                        {modelSetup.status === "downloading" &&
                                            `Downloading on-device model… ${Math.round(modelSetup.progress * 100)}%`}
                                        {modelSetup.status === "ready" &&
                                            "On-device model ready. Generating answer…"}
                                        {modelSetup.status === "cloud-fallback" &&
                                            "On-device model unavailable. Continuing in cloud…"}
                                    </p>

                                    {modelSetup.status === "downloading" && (
                                        <div
                                            className="h-1.5 overflow-hidden rounded-full bg-line"
                                            role="progressbar"
                                            aria-label="On-device model download"
                                            aria-valuemin={0}
                                            aria-valuemax={100}
                                            aria-valuenow={Math.round(modelSetup.progress * 100)}
                                        >
                                            <div
                                                className="h-full rounded-full bg-ink transition-[width]"
                                                style={{
                                                    width: `${Math.round(modelSetup.progress * 100)}%`,
                                                }}
                                            />
                                        </div>
                                    )}
                                </div>
                            )}

                            <div className="space-y-2.5 rounded-xl bg-paper p-4 ring-1 ring-line">
                            <div className="h-3 w-full rounded bg-line motion-safe:animate-pulse" />
                            <div className="h-3 w-11/12 rounded bg-line motion-safe:animate-pulse" />
                            <div className="h-3 w-4/5 rounded bg-line motion-safe:animate-pulse" />
                            <div className="h-3 w-2/3 rounded bg-line motion-safe:animate-pulse" />
                            </div>
                        </div>
                    )}
                </div>

                {/* Answer */}
                {current?.response && (
                    <div className="space-y-3">
                        {current.question && (
                            <p className="font-serif text-base font-medium leading-snug">
                                {current.question}
                            </p>
                        )}
                        <AnswerCard response={current.response} />
                    </div>
                )}

                {/* Empty state */}
                {!current && !aiLoading && !error && (
                    <div className="space-y-1.5 text-muted">
                        <p className="font-serif text-base text-ink">
                            {TASKS[task].emptyTitle}
                        </p>
                        <p className="leading-relaxed">{TASKS[task].emptyBody}</p>
                    </div>
                )}
            </main>

            {/* Input and primary action */}
            <footer className="space-y-3 border-t border-line bg-paper p-3">
                {isAsk && (
                    <div>
                        <label htmlFor="question" className="sr-only">
                            Your question
                        </label>
                        <textarea
                            id="question"
                            rows={2}
                            maxLength={500}
                            value={question}
                            onChange={(e) => setQuestion(e.target.value)}
                            onKeyDown={(e) => {
                                if (e.key === "Enter" && !e.shiftKey) {
                                    e.preventDefault();
                                    if (canRun) void handleRun();
                                }
                            }}
                            disabled={busy}
                            placeholder="Ask a question about this page"
                            className="w-full resize-none rounded-lg bg-paper px-3 py-2 text-sm ring-1 ring-line placeholder:text-muted focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ink disabled:opacity-60"
                        />
                    </div>
                )}

                <Segmented
                    label="Level"
                    value={difficulty}
                    options={LEVELS}
                    onChange={setDifficulty}
                    disabled={busy}
                />
                <div>
                    <label
                        htmlFor="answer-language"
                        className="mb-1.5 block text-xs font-medium text-muted"
                    >
                        Answer language
                    </label>
                    <select
                        id="answer-language"
                        value={effectiveLanguage}
                        onChange={(e) => setLanguage(e.target.value)}
                        disabled={busy || mode === "on-device"}
                        className="w-full rounded-lg bg-paper px-3 py-2 text-sm ring-1 ring-line focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ink disabled:opacity-60"
                    >
                        {LANGUAGES.map((l) => (
                            <option key={l} value={l}>
                                {l}
                            </option>
                        ))}
                    </select>
                    {mode === "on-device" && (
                        <p className="mt-1 text-xs text-muted">
                            On-device answers are in English only. Use Auto or Cloud for
                            other languages.
                        </p>
                    )}
                </div>
                <Segmented
                    label="Processing"
                    value={mode}
                    options={MODES}
                    onChange={setMode}
                    disabled={busy}
                />

                {showOnDeviceHint && (
                    <p className="text-xs text-warn">
                        Whole-page requests can be too large for on-device processing.
                        Select a passage, or switch to Auto.
                    </p>
                )}

                <button
                    onClick={() => void handleRun()}
                    disabled={!canRun}
                    className="flex w-full items-center justify-center gap-2 rounded-lg bg-ink px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-ink/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink disabled:opacity-60"
                >
                    {aiLoading && (
                        <span className="size-4 rounded-full border-2 border-white/30 border-t-white motion-safe:animate-spin" />
                    )}
                    {buttonLabel}
                </button>

                <p className="text-center text-xs text-muted">{privacyNote(mode)}</p>
            </footer>
        </div>
    );
}