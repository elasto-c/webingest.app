export const SegmentedControl = ({ value, options, onChange, disabled }) => (
  <div className="flex bg-gray-100 dark:bg-gray-950 border border-gray-200 dark:border-gray-700 rounded-lg p-1 w-full">
    {options.map((option) => (
      <button
        key={option.value}
        onClick={() => !disabled && onChange(option.value)}
        disabled={disabled}
        className={`flex-1 py-1 text-xs font-medium rounded-md transition-all h-7 ${
          value === option.value
            ? "bg-white dark:bg-indigo-600 text-indigo-600 dark:text-white shadow-sm ring-1 ring-gray-200 dark:ring-0"
            : "text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 hover:bg-gray-200 dark:hover:bg-gray-800"
        } ${disabled ? "opacity-50 cursor-not-allowed" : ""}`}
      >
        {option.label}
      </button>
    ))}
  </div>
);
