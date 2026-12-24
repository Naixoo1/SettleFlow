"use client";

import React, { createContext, useCallback, useContext, useState } from "react";

export type CopilotTab = "trace" | "approvals";

interface WorkspaceContextValue {
  refreshKey: number;
  triggerRefresh: () => void;
  copilotTab: CopilotTab;
  setCopilotTab: (tab: CopilotTab) => void;
  copilotOpenMobile: boolean;
  setCopilotOpenMobile: (open: boolean) => void;
  activeRunId: string | null;
  setActiveRunId: (runId: string | null) => void;
  queuedPrompt: { text: string; nonce: number } | null;
  openCopilotWithPrompt: (prompt: string) => void;
  openApprovalsQueue: () => void;
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

export function WorkspaceProvider({ children }: { children: React.ReactNode }) {
  const [refreshKey, setRefreshKey] = useState(0);
  const [copilotTab, setCopilotTab] = useState<CopilotTab>("trace");
  const [copilotOpenMobile, setCopilotOpenMobile] = useState(false);
  const [activeRunId, setActiveRunId] = useState<string | null>(null);
  const [queuedPrompt, setQueuedPrompt] = useState<{
    text: string;
    nonce: number;
  } | null>(null);

  const triggerRefresh = useCallback(() => {
    setRefreshKey((prev) => prev + 1);
  }, []);

  const openCopilotWithPrompt = useCallback((prompt: string) => {
    setQueuedPrompt({ text: prompt, nonce: Date.now() });
    setCopilotTab("trace");
    setCopilotOpenMobile(true);
  }, []);

  const openApprovalsQueue = useCallback(() => {
    setCopilotTab("approvals");
    setCopilotOpenMobile(true);
  }, []);

  return (
    <WorkspaceContext.Provider
      value={{
        refreshKey,
        triggerRefresh,
        copilotTab,
        setCopilotTab,
        copilotOpenMobile,
        setCopilotOpenMobile,
        activeRunId,
        setActiveRunId,
        queuedPrompt,
        openCopilotWithPrompt,
        openApprovalsQueue,
      }}
    >
      {children}
    </WorkspaceContext.Provider>
  );
}

export function useWorkspace() {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) {
    throw new Error("useWorkspace must be used inside WorkspaceProvider");
  }
  return ctx;
}
