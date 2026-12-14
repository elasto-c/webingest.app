import { useState } from "react";
import { Toast } from "./components/feedback/Toast.jsx";
import { AppHeader } from "./components/layout/AppHeader.jsx";
import { AppFooter } from "./components/layout/AppFooter.jsx";
import { CrawlerSidebar } from "./features/crawler/CrawlerSidebar.jsx";
import { OutputPanel } from "./features/output/OutputPanel.jsx";
import { useTheme } from "./hooks/useTheme.js";
import { createDefaultConfig } from "./config/defaultConfig.js";
import { useWebIngestCrawler } from "./features/crawler/useWebIngestCrawler.js";

export default function WebIngest() {
  const [url, setUrl] = useState("");
  const [toast, setToast] = useState(null);
  const { theme, toggleTheme } = useTheme();

  // Configuration State Consolidated
  const [config, setConfig] = useState(createDefaultConfig);

  const crawler = useWebIngestCrawler();
  const handleStart = () => crawler.start(url, config);

  const showToast = (message) => {
    setToast({ message });
    setTimeout(() => setToast(null), 3000);
  };

  const handleCopy = (txt) => {
    navigator.clipboard.writeText(txt);
    showToast("Content copied to clipboard");
  };

  const handleDownload = (txt, suffix) => {
    const blob = new Blob([txt], { type: "text/markdown" });
    const u = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = u;
    a.download = `webingest-${suffix}-${Date.now()}.md`;
    a.click();
    URL.revokeObjectURL(u);
    showToast("Download started");
  };

  return (
    <div className="min-h-screen flex flex-col bg-gray-50 dark:bg-gray-950 text-gray-900 dark:text-gray-200 font-sans selection:bg-indigo-500/30 transition-colors duration-200">
      {toast && (
        <Toast message={toast.message} onClose={() => setToast(null)} />
      )}

      <AppHeader theme={theme} onToggleTheme={toggleTheme} />

      {/* MAIN */}
      <main className="flex-1 max-w-7xl mx-auto px-2 py-4 md:px-4 md:py-10 w-full">
        <div className="text-center max-w-3xl mx-auto mb-8 md:mb-12 space-y-4">
          <h1 className="text-3xl md:text-5xl font-extrabold tracking-tight text-gray-900 dark:text-white">
            Prompt-friendly websites
          </h1>
          <p className="text-lg md:text-xl text-gray-600 dark:text-gray-300 font-semibold max-w-2xl mx-auto">
            Turn any website into a clean, structured text digest.
          </p>
          <p className="text-sm md:text-base text-gray-500 dark:text-gray-500 font-medium">
            Extract readable web content, optimized for LLM ingestion, RAG, and
            offline analysis.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <CrawlerSidebar
            url={url}
            setUrl={setUrl}
            crawler={crawler}
            config={config}
            setConfig={setConfig}
            onStart={handleStart}
          />
          <OutputPanel
            crawler={crawler}
            config={config}
            onCopy={handleCopy}
            onDownload={handleDownload}
          />
        </div>
      </main>

      <AppFooter />
    </div>
  );
}
