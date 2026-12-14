import {
  FileText, Loader2, Copy, Download, AlertCircle, Scissors,
} from "lucide-react";
import { OutputFragment } from "../../components/output/OutputFragment.jsx";

export function OutputPanel({ crawler, config, onCopy, onDownload }) {
  const outputBytes = crawler.outputParts.sizeBytes ?? new TextEncoder().encode(crawler.outputParts.full).byteLength;
  const terminalLabel = {
    complete: "Complete",
    partial: "Completed with issues",
    stopped: "Stopped — partial output retained",
    error: "Crawler failed",
  }[crawler.status];

  return (
    <div className="lg:col-span-8 flex flex-col h-full min-h-[600px]">
                <div className="bg-white dark:bg-gray-900 rounded-xl border border-gray-200 dark:border-gray-800 flex-1 flex flex-col overflow-hidden shadow-2xl">
                  {/* Responsive Header Architecture */}
                  <div className="flex flex-col gap-3 px-3 py-3 md:px-4 border-b border-gray-200 dark:border-gray-800 bg-gray-50 dark:bg-gray-900">
                    {/* Row 1: Metadata */}
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <FileText className="w-4 h-4 text-gray-500 dark:text-gray-400" />
                        <span className="font-semibold text-sm text-gray-900 dark:text-gray-200">
                          Digest Output
                        </span>
                      </div>
                      <div className="flex items-center gap-3">
                        {crawler.status === "crawling" && (
                          <span className="flex items-center gap-1.5 text-xs text-indigo-600 dark:text-indigo-400 animate-pulse font-mono">
                            <Loader2 className="w-3 h-3 animate-spin" />{" "}
                            {crawler.progress}%
                          </span>
                        )}
                        {terminalLabel && (
                          <span className="text-xs font-mono text-gray-600 dark:text-gray-400">
                            {terminalLabel}
                          </span>
                        )}
                        {crawler.outputParts.full && (
                          <span className="text-xs font-mono text-gray-600 dark:text-gray-500 bg-gray-200 dark:bg-gray-800/50 px-2 py-1 rounded">
                            {(outputBytes / 1024).toFixed(1)} KB
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Row 2: Actions */}
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        onClick={() => onCopy(crawler.outputParts.full)}
                        disabled={!crawler.outputParts.full}
                        className="flex items-center justify-center gap-2 px-3 py-2 bg-indigo-600 hover:bg-indigo-500 active:bg-indigo-700 rounded-lg text-xs font-medium text-white transition-all disabled:opacity-50 disabled:cursor-not-allowed shadow-sm"
                      >
                        <Copy className="w-3.5 h-3.5" /> Copy All
                      </button>
                      <button
                        onClick={() =>
                          onDownload(crawler.outputParts.full, "full")
                        }
                        disabled={!crawler.outputParts.full}
                        className="flex items-center justify-center gap-2 px-3 py-2 border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800/50 hover:bg-gray-50 dark:hover:bg-gray-800 active:bg-gray-100 dark:active:bg-gray-700 rounded-lg text-xs font-medium text-gray-700 dark:text-gray-300 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        <Download className="w-3.5 h-3.5" /> Download All
                      </button>
                    </div>
                  </div>

                  <div className="flex-1 relative bg-gray-50 dark:bg-gray-950 overflow-y-auto p-3 md:p-4 scrollbar-thin scrollbar-thumb-gray-200 dark:scrollbar-thumb-gray-800">
                    {crawler.errorMsg && (
                      <div className="mb-4 bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-500/30 p-4 rounded-lg flex items-center gap-3">
                        <AlertCircle className="w-5 h-5 text-red-600 dark:text-red-500 flex-shrink-0" />
                        <div className="flex-1">
                          <h3 className="text-red-800 dark:text-red-200 text-sm font-semibold">
                            Ingest Failed
                          </h3>
                          <p className="text-red-600 dark:text-red-300/70 text-xs">
                            {crawler.errorMsg}
                          </p>
                        </div>
                        <button
                          onClick={() => crawler.setErrorMsg("")}
                          className="text-xs text-red-600 dark:text-red-400 hover:text-red-800 dark:hover:text-red-300 underline"
                        >
                          Dismiss
                        </button>
                      </div>
                    )}
                    {!crawler.outputParts.full && !crawler.errorMsg ? (
                      <div className="h-full flex flex-col items-center justify-center text-gray-500 dark:text-gray-700 p-8 text-center min-h-[400px]">
                        <div className="w-16 h-16 bg-white dark:bg-gray-900 rounded-full flex items-center justify-center mb-4 border border-gray-200 dark:border-gray-800">
                          <Scissors className="w-8 h-8 opacity-20" />
                        </div>
                        <p className="max-w-xs text-sm">
                          Output will be fragmented into Summary, Directory, and
                          Content sections.
                        </p>
                        <p className="text-xs mt-2 opacity-50">
                          Configured Proxy:{" "}
                          {config.proxy.useCustom ? "Custom" : "Default"}
                        </p>
                      </div>
                    ) : (
                      <div className="space-y-6">
                        <OutputFragment
                          title="Summary"
                          content={crawler.outputParts.summary}
                          onCopy={onCopy}
                          onDownload={(t) => onDownload(t, "summary")}
                        />
                        <OutputFragment
                          title="Directory Structure"
                          content={crawler.outputParts.directory}
                          onCopy={onCopy}
                          onDownload={(t) => onDownload(t, "directory")}
                        />
                        <OutputFragment
                          title="Content of Pages"
                          content={crawler.outputParts.content}
                          onCopy={onCopy}
                          onDownload={(t) => onDownload(t, "content")}
                        />
                      </div>
                    )}
                  </div>
                </div>
              </div>
  );
}
