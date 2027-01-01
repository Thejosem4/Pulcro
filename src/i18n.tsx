import React, { createContext, useContext, useMemo } from "react";

export type AppLanguage = "es" | "en";

export const DEFAULT_APP_LANGUAGE: AppLanguage =
  import.meta.env.VITE_APP_LOCALE === "en" ? "en" : "es";

interface I18nContextValue {
  lang: AppLanguage;
  isEn: boolean;
  tr: (es: string, en: string) => string;
}

const defaultValue: I18nContextValue = {
  lang: DEFAULT_APP_LANGUAGE,
  isEn: DEFAULT_APP_LANGUAGE === "en",
  tr: (es, en) => (DEFAULT_APP_LANGUAGE === "en" ? en : es),
};

const I18nContext = createContext<I18nContextValue>(defaultValue);

export function I18nProvider({
  language,
  children,
}: {
  language?: string;
  children: React.ReactNode;
}) {
  const value = useMemo<I18nContextValue>(() => {
    const lang: AppLanguage =
      language === "en" || language === "es" ? language : DEFAULT_APP_LANGUAGE;
    const isEn = lang === "en";
    return {
      lang,
      isEn,
      tr: (es: string, en: string) => (isEn ? en : es),
    };
  }, [language]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  return useContext(I18nContext);
}
