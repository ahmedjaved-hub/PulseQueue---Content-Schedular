"use client";

import { createContext, useCallback, useContext, useState, type ReactNode } from "react";

export interface ComposerOpenOptions {
  defaultScheduledAtIso?: string;
  defaultChannelId?: string;
  defaultChannelIds?: string[];
  initialMasterBody?: string;
  initialChannelOverrides?: Record<string, string>;
  initialYoutubeTitle?: string;
}

interface ComposerContextValue {
  isOpen: boolean;
  options: ComposerOpenOptions;
  openComposer: (opts?: ComposerOpenOptions) => void;
  closeComposer: () => void;
}

const ComposerContext = createContext<ComposerContextValue | null>(null);

export function ComposerProvider({ children }: { children: ReactNode }) {
  const [isOpen, setIsOpen] = useState(false);
  const [options, setOptions] = useState<ComposerOpenOptions>({});

  const openComposer = useCallback((opts?: ComposerOpenOptions) => {
    setOptions(opts ?? {});
    setIsOpen(true);
  }, []);

  const closeComposer = useCallback(() => {
    setIsOpen(false);
  }, []);

  return (
    <ComposerContext.Provider value={{ isOpen, options, openComposer, closeComposer }}>
      {children}
    </ComposerContext.Provider>
  );
}

export function useComposer() {
  const ctx = useContext(ComposerContext);
  if (!ctx) {
    throw new Error("useComposer must be used inside ComposerProvider");
  }
  return ctx;
}
