"use client";

import * as React from "react";

const NSFW_STORAGE_KEY = "refbox.showNsfw";

interface NsfwContextValue {
  showNsfw: boolean;
  setShowNsfw: (next: boolean) => void;
  toggleNsfw: () => boolean;
}

const NsfwContext = React.createContext<NsfwContextValue>({
  showNsfw: false,
  setShowNsfw: () => {},
  toggleNsfw: () => false,
});

export function NsfwProvider({ children }: { children: React.ReactNode }) {
  const [showNsfw, setShowNsfwState] = React.useState(false);

  React.useEffect(() => {
    try {
      const saved = window.localStorage.getItem(NSFW_STORAGE_KEY);
      if (saved === "1" || saved === "true") {
        setShowNsfwState(true);
      }
    } catch {
      /* ignore localStorage errors */
    }
  }, []);

  const persist = React.useCallback((next: boolean) => {
    try {
      window.localStorage.setItem(NSFW_STORAGE_KEY, next ? "1" : "0");
    } catch {
      /* ignore localStorage errors */
    }
  }, []);

  const setShowNsfw = React.useCallback(
    (next: boolean) => {
      setShowNsfwState(next);
      persist(next);
    },
    [persist]
  );

  const toggleNsfw = React.useCallback(() => {
    let nextValue = false;
    setShowNsfwState((prev) => {
      nextValue = !prev;
      persist(nextValue);
      return nextValue;
    });
    return nextValue;
  }, [persist]);

  const value = React.useMemo(
    () => ({ showNsfw, setShowNsfw, toggleNsfw }),
    [showNsfw, setShowNsfw, toggleNsfw]
  );

  return <NsfwContext.Provider value={value}>{children}</NsfwContext.Provider>;
}

export function useNsfw() {
  return React.useContext(NsfwContext);
}
