import React from 'react';
import { Sun, Sunrise, Moon, MoonStar } from 'lucide-react';
import { useTheme } from '../context/ThemeContext';

interface ThemeToggleButtonProps {
  className?: string;
}

export const ThemeToggleButton: React.FC<ThemeToggleButtonProps> = ({ className = '' }) => {
  const { theme, themeLabel, toggleTheme } = useTheme();

  const renderIcon = () => {
    switch (theme) {
      case 'light-sky':
        return <Sun className="w-4 h-4 text-sky-600" />;
      case 'light-warm':
        return <Sunrise className="w-4 h-4 text-amber-600" />;
      case 'dark-graphite':
        return <Moon className="w-4 h-4 text-indigo-300" />;
      case 'dark-oled':
        return <MoonStar className="w-4 h-4 text-sky-300" />;
    }
  };

  return (
    <button
      type="button"
      onClick={toggleTheme}
      className={`btn-icon-theme ${className}`.trim()}
      title={themeLabel}
      aria-label={themeLabel}
    >
      {renderIcon()}
    </button>
  );
};
