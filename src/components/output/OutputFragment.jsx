import { Copy, Download } from "lucide-react";

export const OutputFragment = ({ title, content, onCopy, onDownload }) => (
  <div className="flex flex-col border border-gray-200 dark:border-gray-800 rounded-lg overflow-hidden bg-white dark:bg-gray-950 mb-4 shadow-sm">
    <div className="flex items-center justify-between px-4 py-2 bg-gray-50 dark:bg-gray-900 border-b border-gray-200 dark:border-gray-800">
      <span className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">
        {title}
      </span>
      <div className="flex items-center gap-1">
        <button
          onClick={() => onCopy(content)}
          disabled={!content}
          className="p-1.5 hover:bg-gray-200 dark:hover:bg-gray-800 rounded text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white disabled:opacity-30"
        >
          <Copy className="w-3.5 h-3.5" />
        </button>
        <button
          onClick={() => onDownload(content, title)}
          disabled={!content}
          className="p-1.5 hover:bg-gray-200 dark:hover:bg-gray-800 rounded text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white disabled:opacity-30"
        >
          <Download className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
    <textarea
      className="w-full h-48 bg-white dark:bg-gray-950 text-gray-800 dark:text-gray-300 font-mono text-sm p-3 resize-y outline-none border-none focus:ring-0"
      value={content}
      readOnly
      spellCheck="false"
    />
  </div>
);
