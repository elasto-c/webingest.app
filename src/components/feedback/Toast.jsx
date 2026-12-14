import { CheckCircle, X } from "lucide-react";

export const Toast = ({ message, onClose }) => (
  <div className="fixed bottom-6 right-6 z-50 animate-in fade-in slide-in-from-bottom-4 duration-300">
    <div className="bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-gray-900 dark:text-gray-100 px-4 py-3 rounded-xl shadow-2xl flex items-center gap-3">
      <div className="bg-green-500/20 p-1.5 rounded-full">
        <CheckCircle className="w-4 h-4 text-green-600 dark:text-green-500" />
      </div>
      <span className="text-sm font-medium">{message}</span>
      <button
        onClick={onClose}
        className="ml-2 text-gray-500 hover:text-gray-900 dark:hover:text-white transition-colors"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  </div>
);
