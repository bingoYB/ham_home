import { useCallback, useRef, useState, type RefObject } from "react";
import type { ChatHandle, ChatState } from "@pi-web-harness/ui-react";
import { useAgentInputActivity } from "./useAgentInputActivity";

/** The avatar's mood: asleep when idle, busy while a run goes, alert when it needs the user. */
export type AgentAvatarState = "sleeping" | "alerting" | "working" | undefined;

const IDLE_STATE: ChatState = { sessionId: null, status: "idle", waiting: false };

/**
 * The avatar's state for what the chat reports: alert while a tool call waits
 * for the user or after a failed run, busy while a run goes, asleep when the
 * user has left the chat alone.
 *
 * Example:
 * ```ts
 * avatarStateOf({ sessionId: "s", status: "running", waiting: false }, false); // "working"
 * ```
 */
export function avatarStateOf(state: ChatState, sleeping: boolean): AgentAvatarState {
  if (state.waiting || state.status === "failed") return "alerting";
  if (state.status === "running") return "working";
  return sleeping ? "sleeping" : undefined;
}

export interface UseAgentChatWindowReturn {
  isOpen: boolean;
  open: () => void;
  close: () => void;
  /** What the user types in the collapsed launcher bar. */
  launcherQuery: string;
  setLauncherQuery: (query: string) => void;
  /** Open the window and send the launcher's text as the first message of a new chat. */
  submitLauncher: (text: string) => void;
  chatRef: RefObject<ChatHandle | null>;
  /** Pass to the chat's `onStateChange`. */
  onStateChange: (state: ChatState) => void;
  chatState: ChatState;
  /** True while a run is going. */
  busy: boolean;
  avatarState: AgentAvatarState;
  /** Focus tracking of the chat, for the avatar's sleep. */
  onFocus: () => void;
  onBlur: () => void;
}

/**
 * The assistant window's own state: open or collapsed, the launcher bar's
 * text, and what the chat reports about its run.
 *
 * Example:
 * ```tsx
 * const window = useAgentChatWindow();
 * <Chat ref={window.chatRef} onStateChange={window.onStateChange} />;
 * ```
 */
export function useAgentChatWindow(): UseAgentChatWindowReturn {
  const [isOpen, setIsOpen] = useState(false);
  const [launcherQuery, setLauncherQuery] = useState("");
  const [chatState, setChatState] = useState<ChatState>(IDLE_STATE);
  const chatRef = useRef<ChatHandle | null>(null);
  // Text from the launcher that waits for the chat to show a new conversation.
  const pendingText = useRef<string | null>(null);
  const activity = useAgentInputActivity(isOpen);

  const onStateChange = useCallback((state: ChatState) => {
    setChatState(state);
    const text = pendingText.current;
    if (text === null || state.sessionId !== null) return;
    pendingText.current = null;
    // The chat drew the new conversation in this render: its send goes there now.
    window.setTimeout(() => void chatRef.current?.send(text), 0);
  }, []);

  const submitLauncher = useCallback(
    (text: string) => {
      setIsOpen(true);
      setLauncherQuery("");
      const chat = chatRef.current;
      if (chat && chatState.sessionId === null) {
        void chat.send(text);
        return;
      }
      pendingText.current = text;
      chat?.newSession();
    },
    [chatState.sessionId],
  );

  const busy = chatState.status === "running";
  const avatarState = avatarStateOf(chatState, activity.sleeping);

  return {
    isOpen,
    open: useCallback(() => setIsOpen(true), []),
    close: useCallback(() => setIsOpen(false), []),
    launcherQuery,
    setLauncherQuery,
    submitLauncher,
    chatRef,
    onStateChange,
    chatState,
    busy,
    avatarState,
    onFocus: activity.onFocus,
    onBlur: activity.onBlur,
  };
}
