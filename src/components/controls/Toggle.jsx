export const Toggle = ({ enabled, onClick, disabled, visible = true }) => {
  if (!visible) return <div className="w-7 h-4" />; // Placeholder for alignment

  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className={`w-7 h-4 flex items-center rounded-full px-0.5 transition-colors ${
        enabled ? "bg-indigo-600" : "bg-gray-300 dark:bg-gray-700"
      } ${disabled ? "opacity-50 cursor-not-allowed" : "cursor-pointer"}`}
    >
      <div
        className={`w-3 h-3 rounded-full bg-white transition-transform shadow-sm ${
          enabled ? "translate-x-3" : "translate-x-0"
        }`}
      />
    </button>
  );
};
