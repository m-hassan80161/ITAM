import { createContext, type ReactNode, useContext, useEffect, useMemo, useState } from "react";

export type Language = "ar" | "en";

interface LocaleContextValue {
  language: Language;
  setLanguage: (language: Language) => void;
  isEnglish: boolean;
}

const LocaleContext = createContext<LocaleContextValue | null>(null);
const STORAGE_KEY = "itam-language";

function getInitialLanguage(): Language {
  try {
    return window.localStorage.getItem(STORAGE_KEY) === "en" ? "en" : "ar";
  } catch {
    return "ar";
  }
}

export function LocaleProvider({ children }: { children: ReactNode }) {
  const [language, setLanguage] = useState<Language>(getInitialLanguage);

  useEffect(() => {
    document.documentElement.lang = language;
    document.documentElement.dir = language === "ar" ? "rtl" : "ltr";
    document.title = language === "en"
      ? "IT Asset & Onboarding Platform"
      : "منصة إدارة الأصول التقنية";
    try {
      window.localStorage.setItem(STORAGE_KEY, language);
    } catch {
      // The selected language remains active for this session if storage is unavailable.
    }
  }, [language]);

  const value = useMemo(
    () => ({ language, setLanguage, isEnglish: language === "en" }),
    [language],
  );

  return <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>;
}

export function useLanguage() {
  const context = useContext(LocaleContext);
  if (!context) throw new Error("useLanguage must be used within LocaleProvider");
  return context;
}
