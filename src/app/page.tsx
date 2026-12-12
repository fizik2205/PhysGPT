"use client";

import { useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import {
  ArrowUp,
  Paperclip,
  PanelLeft,
  MessageCircle,
  X,
  Send,
  Film,
  Loader2,
  Plus,
  Image as ImageIcon,
} from "lucide-react";

interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

interface HistoryItem {
  id: string;
  title: string;
  problem: string;
  solution: string;
  createdAt: string;
}

function MathMarkdown({ content }: { content: string }) {
  return (
    <div className="prose prose-zinc max-w-none text-[15px] leading-relaxed break-words">
      <ReactMarkdown remarkPlugins={[remarkMath]} rehypePlugins={[rehypeKatex]}>
        {content}
      </ReactMarkdown>
    </div>
  );
}

export default function PhysGPTPage() {
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyItems, setHistoryItems] = useState<HistoryItem[]>([]);

  const [authModalMode, setAuthModalMode] = useState<"login" | "signup" | null>(null);
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [emailInput, setEmailInput] = useState("");

  const [problem, setProblem] = useState("");
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [imageBase64, setImageBase64] = useState<string | null>(null);
  const [imageMimeType, setImageMimeType] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [solution, setSolution] = useState("");
  const [solving, setSolving] = useState(false);
  const [solveError, setSolveError] = useState("");
  const [remainingSolves, setRemainingSolves] = useState<number>(5);

  const [videoUrl, setVideoUrl] = useState("");
  const [videoLoading, setVideoLoading] = useState(false);
  const [videoError, setVideoError] = useState("");

  const [helperOpen, setHelperOpen] = useState(false);
  const [helperInput, setHelperInput] = useState("");
  const [helperMessages, setHelperMessages] = useState<ChatMessage[]>([]);
  const [helperLoading, setHelperLoading] = useState(false);

  useEffect(() => {
    try {
      const saved = localStorage.getItem("physgpt_history");
      if (saved) setHistoryItems(JSON.parse(saved));
      const savedUser = localStorage.getItem("physgpt_user");
      if (savedUser) setUserEmail(savedUser);
    } catch {
      // Ignore storage read issues
    }
  }, []);

  function saveToHistory(probText: string, solText: string) {
    const label = probText.trim() || "Uploaded image problem";
    const entry: HistoryItem = {
      id: Date.now().toString(),
      title: label.slice(0, 48) + (label.length > 48 ? "..." : ""),
      problem: label,
      solution: solText,
      createdAt: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
    };
    const updated = [entry, ...historyItems].slice(0, 25);
    setHistoryItems(updated);
    try {
      localStorage.setItem("physgpt_history", JSON.stringify(updated));
    } catch {
      // Ignore quota errors
    }
  }

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result as string;
      setImagePreview(result);
      const [meta, base64] = result.split(",");
      const mimeMatch = meta.match(/data:(.*?);base64/);
      setImageMimeType(mimeMatch ? mimeMatch[1] : file.type);
      setImageBase64(base64);
    };
    reader.readAsDataURL(file);
  }

  function clearImage() {
    setImagePreview(null);
    setImageBase64(null);
    setImageMimeType(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  function handleNewProblem() {
    setProblem("");
    clearImage();
    setSolution("");
    setSolveError("");
    setVideoUrl("");
    setVideoError("");
    setHelperMessages([]);
    setHelperOpen(false);
  }

  async function handleSolve(e?: React.FormEvent) {
    if (e) e.preventDefault();
    if ((!problem.trim() && !imageBase64) || solving) return;

    setSolving(true);
    setSolveError("");
    setSolution("");
    setVideoUrl("");
    setVideoError("");
    setHelperMessages([]);

    try {
      const res = await fetch("/api/solve", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ problem, imageBase64, imageMimeType }),
      });

      const raw = await res.text();
      let data;
      try {
        data = JSON.parse(raw);
      } catch {
        throw new Error(`Server returned invalid response (${res.status}). Check /api/solve.`);
      }

      if (res.status === 429 || data.limitReached) {
        setRemainingSolves(0);
        setSolveError(data.error || "Daily limit reached (5/5). Log in or upgrade for more.");
        return;
      }

      if (!res.ok) throw new Error(data.error || "Failed to solve problem.");

      setSolution(data.solution);
      if (typeof data.remaining === "number") setRemainingSolves(data.remaining);
      saveToHistory(problem, data.solution);
    } catch (err) {
      setSolveError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setSolving(false);
    }
  }

  async function handleGenerateVideo() {
    if (!solution || videoLoading) return;
    setVideoLoading(true);
    setVideoError("");

    try {
      const res = await fetch("/api/manim", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          problem: problem.trim() || "Physics problem from uploaded image",
          solution,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not generate video.");
      setVideoUrl(data.videoUrl);
    } catch (err) {
      setVideoError(err instanceof Error ? err.message : "Video generation failed.");
    } finally {
      setVideoLoading(false);
    }
  }

  async function handleHelperSend(e: React.FormEvent) {
    e.preventDefault();
    if (!helperInput.trim() || helperLoading) return;

    const userMsg: ChatMessage = { role: "user", content: helperInput.trim() };
    const nextMessages = [...helperMessages, userMsg];
    setHelperMessages(nextMessages);
    setHelperInput("");
    setHelperLoading(true);

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          problem,
          solution,
          history: nextMessages,
          message: userMsg.content,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Chat failed");
      setHelperMessages([...nextMessages, { role: "assistant", content: data.reply }]);
    } catch {
      setHelperMessages([
        ...nextMessages,
        { role: "assistant", content: "Could not answer right now. Please try again." },
      ]);
    } finally {
      setHelperLoading(false);
    }
  }

  function completeSignIn(emailValue: string) {
    setUserEmail(emailValue);
    localStorage.setItem("physgpt_user", emailValue);
    setEmailInput("");
    setAuthModalMode(null);
  }

  function handleAuthSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!emailInput.trim()) return;
    completeSignIn(emailInput.trim());
  }

  return (
    <div className="min-h-screen flex flex-col relative">
      <header className="w-full px-5 py-4 flex items-center justify-between sticky top-0 z-20">
        <button
          type="button"
          onClick={() => setHistoryOpen(true)}
          className="inline-flex items-center gap-2 rounded-full bg-white/90 backdrop-blur border border-zinc-200 px-3.5 py-2 text-xs font-medium text-zinc-800 shadow-xs hover:bg-zinc-50 transition"
          title="Open chat history"
        >
          <PanelLeft className="w-4 h-4" />
          <span>History</span>
        </button>

        <div className="flex items-center gap-2">
          <span className="hidden sm:inline-block text-xs text-zinc-500 bg-white/90 border border-zinc-200 rounded-full px-3 py-1.5">
            {remainingSolves}/5 free today
          </span>

          {userEmail ? (
            <button
              type="button"
              onClick={() => {
                setUserEmail(null);
                localStorage.removeItem("physgpt_user");
              }}
              className="rounded-full bg-white border border-zinc-200 px-3.5 py-2 text-xs font-medium text-zinc-800 hover:bg-zinc-50"
            >
              {userEmail} · Sign out
            </button>
          ) : (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setAuthModalMode("login")}
                className="rounded-full bg-white/90 border border-zinc-200 px-3.5 py-2 text-xs font-medium text-zinc-800 hover:bg-zinc-50 transition"
              >
                Log in
              </button>
              <button
                type="button"
                onClick={() => setAuthModalMode("signup")}
                className="rounded-full bg-zinc-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-zinc-800 transition"
              >
                Sign up
              </button>
            </div>
          )}
        </div>
      </header>

      <main
        className={`flex-1 flex flex-col items-center px-4 pb-24 transition-all ${
          solution ? "pt-6" : "justify-center -mt-12"
        }`}
      >
        <div className="w-full max-w-2xl flex flex-col items-center">
          <h1 className="text-3xl sm:text-4xl font-semibold tracking-tight text-zinc-950 mb-5 select-none">
            PhysGPT
          </h1>

          <form
            onSubmit={handleSolve}
            className="w-full rounded-3xl bg-white border border-zinc-200 shadow-sm focus-within:border-zinc-400 focus-within:shadow-md transition p-3.5"
          >
            {imagePreview && (
              <div className="mb-2.5 inline-flex items-center gap-2 rounded-xl border border-zinc-200 bg-zinc-50 p-1.5 pr-2.5">
                <img
                  src={imagePreview}
                  alt="Uploaded problem"
                  className="h-12 w-12 rounded-lg object-cover border border-zinc-200"
                />
                <span className="text-xs text-zinc-600 flex items-center gap-1">
                  <ImageIcon className="w-3.5 h-3.5" />
                  Problem image attached
                </span>
                <button
                  type="button"
                  onClick={clearImage}
                  className="text-zinc-400 hover:text-zinc-800 ml-1"
                  aria-label="Remove image"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            <textarea
              rows={3}
              value={problem}
              onChange={(e) => setProblem(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  handleSolve();
                }
              }}
              placeholder="Paste your physics problem here..."
              className="w-full resize-none bg-transparent text-sm sm:text-[15px] text-zinc-900 placeholder:text-zinc-400 focus:outline-none px-1"
            />

            <div className="mt-2 pt-1 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleFileChange}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-full border border-zinc-200 bg-zinc-50 hover:bg-zinc-100 px-3 py-1.5 text-xs font-medium text-zinc-700 transition"
                  title="Upload problem image"
                >
                  <Paperclip className="w-3.5 h-3.5" />
                  <span>Upload</span>
                </button>

                {solution && (
                  <button
                    type="button"
                    onClick={handleNewProblem}
                    className="inline-flex items-center gap-1 rounded-full border border-zinc-200 bg-white hover:bg-zinc-50 px-3 py-1.5 text-xs font-medium text-zinc-600 transition"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>New</span>
                  </button>
                )}
              </div>

              <button
                type="submit"
                disabled={solving || (!problem.trim() && !imageBase64)}
                className="h-9 w-9 rounded-full bg-zinc-950 text-white flex items-center justify-center hover:bg-zinc-800 disabled:opacity-30 disabled:cursor-not-allowed transition"
                aria-label="Send problem"
                title="Solve problem"
              >
                {solving ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <ArrowUp className="w-4 h-4" />
                )}
              </button>
            </div>
          </form>

          {solveError && (
            <div className="w-full mt-4 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700">
              {solveError}
            </div>
          )}

          {solution && (
            <div className="w-full mt-6 rounded-3xl bg-white border border-zinc-200 shadow-xs p-6 sm:p-8 space-y-6">
              <MathMarkdown content={solution} />

              <div className="pt-5 border-t border-zinc-100 flex flex-col gap-4">
                {!videoUrl && (
                  <div className="flex items-center justify-between flex-wrap gap-3">
                    <span className="text-xs text-zinc-500">
                      Want a visual walkthrough of the vectors and equations?
                    </span>
                    <button
                      type="button"
                      onClick={handleGenerateVideo}
                      disabled={videoLoading}
                      className="inline-flex items-center gap-2 rounded-full bg-zinc-950 hover:bg-zinc-800 disabled:opacity-50 text-white text-xs font-medium px-4 py-2.5 transition"
                    >
                      {videoLoading ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Film className="w-3.5 h-3.5" />
                      )}
                      <span>
                        {videoLoading
                          ? "Generating Manim Video (~20s)..."
                          : "Generate Video Explanation"}
                      </span>
                    </button>
                  </div>
                )}

                {videoError && <p className="text-xs text-red-600">{videoError}</p>}

                {videoUrl && (
                  <div className="rounded-2xl overflow-hidden border border-zinc-200 bg-black">
                    <video src={videoUrl} controls autoPlay className="w-full max-h-[420px]" />
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </main>

      {historyOpen && (
        <div className="fixed inset-0 z-40 flex">
          <div
            className="fixed inset-0 bg-black/20 backdrop-blur-[1px]"
            onClick={() => setHistoryOpen(false)}
          />
          <aside className="relative z-50 w-72 max-w-[82vw] bg-white border-r border-zinc-200 h-full flex flex-col p-4 shadow-xl">
            <div className="flex items-center justify-between pb-3 border-b border-zinc-100">
              <span className="text-sm font-semibold text-zinc-900">History</span>
              <button
                type="button"
                onClick={() => setHistoryOpen(false)}
                className="p-1 rounded-full hover:bg-zinc-100 text-zinc-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                handleNewProblem();
                setHistoryOpen(false);
              }}
              className="mt-3 w-full inline-flex items-center justify-center gap-1.5 rounded-xl border border-zinc-200 py-2 text-xs font-medium text-zinc-800 hover:bg-zinc-50"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>New Problem</span>
            </button>

            <div className="mt-4 flex-1 overflow-y-auto space-y-1.5">
              {historyItems.length === 0 ? (
                <p className="text-xs text-zinc-400 px-1">No solved problems yet.</p>
              ) : (
                historyItems.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setProblem(item.problem);
                      setSolution(item.solution);
                      setVideoUrl("");
                      setHelperMessages([]);
                      setHistoryOpen(false);
                    }}
                    className="w-full text-left rounded-xl p-2.5 hover:bg-zinc-100 transition"
                  >
                    <div className="text-xs font-medium text-zinc-800 truncate">{item.title}</div>
                    <div className="text-[11px] text-zinc-400 mt-0.5">{item.createdAt}</div>
                  </button>
                ))
              )}
            </div>
          </aside>
        </div>
      )}

      {(solution || solving) && !helperOpen && (
        <button
          type="button"
          onClick={() => setHelperOpen(true)}
          className="fixed bottom-6 right-6 z-30 h-13 w-13 rounded-full bg-zinc-950 text-white shadow-lg hover:bg-zinc-800 hover:scale-105 transition flex items-center justify-center"
          aria-label="Open mini helper"
          title="Ask follow-up questions"
        >
          <MessageCircle className="w-5 h-5" />
        </button>
      )}

      {helperOpen && (
        <aside className="fixed bottom-5 right-5 z-40 w-[350px] max-w-[92vw] h-[480px] max-h-[80vh] rounded-3xl bg-white border border-zinc-200 shadow-2xl flex flex-col overflow-hidden">
          <div className="px-4 py-3 border-b border-zinc-100 flex items-center justify-between bg-zinc-50/70">
            <div>
              <div className="text-xs font-semibold text-zinc-900">PhysGPT Helper</div>
              <div className="text-[11px] text-zinc-500">Ask extra questions about this step</div>
            </div>
            <button
              type="button"
              onClick={() => setHelperOpen(false)}
              className="p-1.5 rounded-full hover:bg-zinc-200/70 text-zinc-500"
              aria-label="Close helper"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-3.5 space-y-2.5">
            {helperMessages.length === 0 ? (
              <p className="text-xs text-zinc-400 leading-relaxed">
                Confused about a sign, substitution, or physical assumption? Ask here.
              </p>
            ) : (
              helperMessages.map((msg, i) => (
                <div
                  key={i}
                  className={
                    msg.role === "user"
                      ? "ml-6 rounded-2xl bg-zinc-900 text-white px-3.5 py-2.5 text-xs"
                      : "mr-4 rounded-2xl bg-zinc-100 text-zinc-900 px-3.5 py-2.5 text-xs"
                  }
                >
                  {msg.role === "user" ? msg.content : <MathMarkdown content={msg.content} />}
                </div>
              ))
            )}
            {helperLoading && (
              <div className="flex items-center gap-1.5 text-xs text-zinc-400">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Thinking...</span>
              </div>
            )}
          </div>

          <form onSubmit={handleHelperSend} className="p-2.5 border-t border-zinc-100 flex gap-1.5">
            <input
              type="text"
              value={helperInput}
              onChange={(e) => setHelperInput(e.target.value)}
              placeholder="Ask a follow-up..."
              className="flex-1 rounded-full bg-zinc-100 px-3.5 py-2 text-xs text-zinc-900 placeholder:text-zinc-400 focus:outline-none"
            />
            <button
              type="submit"
              disabled={helperLoading || !helperInput.trim()}
              className="h-8 w-8 rounded-full bg-zinc-950 text-white flex items-center justify-center disabled:opacity-30"
              aria-label="Send follow-up"
            >
              <Send className="w-3.5 h-3.5" />
            </button>
          </form>
        </aside>
      )}

      {authModalMode && (
        <div className="fixed inset-0 z-50 bg-black/30 backdrop-blur-[1px] flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-3xl bg-white border border-zinc-200 p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-zinc-900">
                {authModalMode === "login" ? "Log in to PhysGPT" : "Sign up for PhysGPT"}
              </h2>
              <button
                type="button"
                onClick={() => setAuthModalMode(null)}
                className="p-1 rounded-full hover:bg-zinc-100 text-zinc-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => completeSignIn("google-user@gmail.com")}
              className="w-full rounded-xl border border-zinc-200 bg-white hover:bg-zinc-50 text-zinc-900 text-sm font-medium py-2.5 flex items-center justify-center gap-2 transition"
            >
              <span>Continue with Google</span>
            </button>

            <div className="relative flex items-center py-1">
              <div className="flex-grow border-t border-zinc-100" />
              <span className="mx-3 text-[11px] uppercase tracking-wider text-zinc-400">
                or type email
              </span>
              <div className="flex-grow border-t border-zinc-100" />
            </div>

            <form onSubmit={handleAuthSubmit} className="space-y-3">
              <input
                type="email"
                required
                value={emailInput}
                onChange={(e) => setEmailInput(e.target.value)}
                placeholder="you@example.com"
                className="w-full rounded-xl border border-zinc-200 px-3.5 py-2.5 text-sm focus:outline-none focus:border-zinc-900"
              />
              <button
                type="submit"
                className="w-full rounded-xl bg-zinc-950 hover:bg-zinc-800 text-white text-sm font-medium py-2.5 transition"
              >
                {authModalMode === "login" ? "Continue with Email" : "Sign up with Email"}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}