import { useState } from "react";
import { Database, Github, Menu, Moon, Sun, X } from "lucide-react";

export function AppHeader({ theme, onToggleTheme }) {
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const renderThemeToggle = () => (
    <button
      onClick={onToggleTheme}
      className="text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white transition-colors"
      aria-label="Toggle theme"
    >
      {theme === "dark" ? <Sun className="w-5 h-5" /> : <Moon className="w-5 h-5" />}
    </button>
  );

  return (
    <header className="border-b border-gray-200 dark:border-gray-800 bg-white/80 dark:bg-gray-900/50 backdrop-blur sticky top-0 z-20">
      <div className="max-w-7xl mx-auto px-4 h-16 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Database className="w-6 h-6 text-indigo-600 dark:text-indigo-500" />
          <span className="font-bold text-lg tracking-tight text-gray-900 dark:text-white">webingest.app</span>
        </div>
        <div className="hidden md:flex items-center gap-6">
          <a href="https://github.com/elasto-c/webingest.app" target="_blank" rel="noopener noreferrer" className="text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white transition-colors" aria-label="GitHub repository">
            <Github className="w-5 h-5" />
          </a>
          {renderThemeToggle()}
        </div>
        <button className="md:hidden text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white" onClick={() => setIsMenuOpen(!isMenuOpen)} aria-label="Toggle navigation">
          {isMenuOpen ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
        </button>
      </div>
      {isMenuOpen && (
        <div className="md:hidden border-b border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 px-4 py-6">
          <div className="flex items-center justify-center gap-6">
            <a href="https://github.com/elasto-c/webingest.app" target="_blank" rel="noopener noreferrer" className="text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white transition-colors" aria-label="GitHub repository">
              <Github className="w-5 h-5" />
            </a>
            {renderThemeToggle()}
          </div>
        </div>
      )}
    </header>
  );
}
