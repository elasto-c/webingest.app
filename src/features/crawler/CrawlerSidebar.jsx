import { Globe, Loader2, Play } from "lucide-react";
import { ConfigPanel } from "../../components/configuration/ConfigPanel.jsx";
import { LogTerminal } from "../../components/logs/LogTerminal.jsx";

export function CrawlerSidebar({ url, setUrl, crawler, config, setConfig, onStart }) {
  return (
    <div className="lg:col-span-4 space-y-6">
                <div className="bg-white dark:bg-gray-900 rounded-xl border border-gray-200 dark:border-gray-800 p-3 md:p-5 shadow-xl">
                  <label className="block text-sm font-medium text-gray-500 dark:text-gray-400 mb-2">
                    Target Website URL
                  </label>
                  <div className="relative">
                    <Globe className="absolute left-3 top-3 w-5 h-5 text-gray-400 dark:text-gray-500" />
                    <input
                      type="url"
                      placeholder="https://example.com"
                      value={url}
                      onChange={(e) => setUrl(e.target.value)}
                      disabled={crawler.status === "crawling"}
                      className="w-full h-11 bg-gray-50 dark:bg-gray-950 border border-gray-200 dark:border-gray-700 rounded-lg pl-10 pr-3 text-gray-900 dark:text-white focus:ring-2 focus:ring-indigo-500 focus:border-transparent outline-none transition-all placeholder:text-gray-400 dark:placeholder:text-gray-600"
                    />
                  </div>
                  {crawler.status === "crawling" ? (
                    <button
                      onClick={crawler.stop}
                      className="mt-4 w-full flex items-center justify-center gap-2 bg-red-50 dark:bg-red-500/10 hover:bg-red-100 dark:hover:bg-red-500/20 text-red-600 dark:text-red-400 border border-red-200 dark:border-red-500/20 py-2.5 rounded-lg transition-colors font-medium"
                    >
                      <Loader2 className="w-4 h-4 animate-spin" /> Stop Ingest
                    </button>
                  ) : (
                    <button
                      onClick={onStart}
                      disabled={!url}
                      className={`mt-4 w-full flex items-center justify-center gap-2 py-2.5 rounded-lg transition-all font-medium shadow-lg ${!url ? "bg-gray-100 dark:bg-gray-800 text-gray-400 dark:text-gray-500 cursor-not-allowed" : "bg-indigo-600 hover:bg-indigo-500 text-white shadow-indigo-500/20 hover:shadow-indigo-500/30"}`}
                    >
                      <Play className="w-4 h-4 fill-current" /> Start Ingest
                    </button>
                  )}
                </div>

                {crawler.status !== "crawling" && (
                  <ConfigPanel
                    config={config}
                    setConfig={setConfig}
                    isLocked={false}
                  />
                )}

                <LogTerminal logs={crawler.logs} />
              </div>
  );
}
