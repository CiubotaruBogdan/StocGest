import React, { createContext, useContext, useEffect, useState } from 'react';

export type ThemeMode = 'light-sky' | 'light-warm' | 'dark-graphite' | 'dark-oled';

export const THEME_ORDER: ThemeMode[] = [
  'light-sky',
  'light-warm',
  'dark-graphite',
  'dark-oled',
];

export const THEME_META: Record<
  ThemeMode,
  { name: string; nextName: string; isDark: boolean }
> = {
  'light-sky': {
    name: 'Zi clară',
    nextName: 'zi caldă',
    isDark: false,
  },
  'light-warm': {
    name: 'Zi caldă',
    nextName: 'noapte grafit',
    isDark: false,
  },
  'dark-graphite': {
    name: 'Noapte grafit',
    nextName: 'noapte negru pur',
    isDark: true,
  },
  'dark-oled': {
    name: 'Noapte negru pur',
    nextName: 'zi clară',
    isDark: true,
  },
};

function normalizeSavedTheme(raw: string | null): ThemeMode | null {
  if (!raw) return null;
  if (raw === 'light') return 'light-sky';
  if (raw === 'dark') return 'dark-graphite';
  if (THEME_ORDER.includes(raw as ThemeMode)) return raw as ThemeMode;
  return null;
}

interface ThemeContextValue {
  theme: ThemeMode;
  isDark: boolean;
  themeLabel: string;
  toggleTheme: () => void;
  setTheme: (theme: ThemeMode) => void;
}

const ThemeContext = createContext<ThemeContextValue>({
  theme: 'light-sky',
  isDark: false,
  themeLabel: 'Temă: zi clară',
  toggleTheme: () => {},
  setTheme: () => {},
});

export const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [theme, setThemeState] = useState<ThemeMode>(() => {
    try {
      const saved = normalizeSavedTheme(localStorage.getItem('stocgest_theme'));
      if (saved) return saved;
      if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) {
        return 'dark-graphite';
      }
    } catch {
      // ignore
    }
    return 'light-sky';
  });

  useEffect(() => {
    const root = document.documentElement;
    const isDarkTheme = THEME_META[theme].isDark;
    root.dataset.theme = theme;
    if (isDarkTheme) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem('stocgest_theme', theme);
    } catch {
      // ignore
    }
  }, [theme]);

  const setTheme = (next: ThemeMode) => setThemeState(next);

  const toggleTheme = () => {
    setThemeState((prev) => {
      const idx = THEME_ORDER.indexOf(prev);
      return THEME_ORDER[(idx + 1) % THEME_ORDER.length];
    });
  };

  const meta = THEME_META[theme];
  const themeLabel = `Temă: ${meta.name.toLowerCase()} (click pentru ${meta.nextName})`;

  return (
    <ThemeContext.Provider
      value={{
        theme,
        isDark: meta.isDark,
        themeLabel,
        toggleTheme,
        setTheme,
      }}
    >
      {children}
    </ThemeContext.Provider>
  );
};

export const useTheme = () => useContext(ThemeContext);
