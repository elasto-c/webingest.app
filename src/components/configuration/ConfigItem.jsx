import { Toggle } from "../controls/Toggle.jsx";

export const ConfigItem = ({
  icon: Icon,
  title,
  description,
  enabled,
  onToggle,
  control,
  footerAction,
  disabled,
  hideToggle = false,
}) => (
  <div className="py-4 border-b border-gray-200/50 dark:border-gray-800/50 last:border-0">
    {/* Row 1: Header + Toggle */}
    <div className="flex items-center justify-between mb-2">
      <div className="flex items-center gap-2 text-sm font-medium text-gray-700 dark:text-gray-300">
        <Icon className="w-4 h-4 text-gray-400 dark:text-gray-500" />
        {title}
      </div>
      <Toggle
        enabled={enabled}
        onClick={onToggle}
        disabled={disabled}
        visible={!hideToggle}
      />
    </div>

    {/* Row 2: Description */}
    <p className="text-xs text-gray-500 dark:text-gray-500 mb-3 leading-relaxed max-w-[95%]">
      {description}
    </p>

    {/* Row 3: Control */}
    {control && <div className="mb-2 w-full">{control}</div>}

    {/* Row 4: Footer Action */}
    {footerAction && <div className="text-xs mt-1">{footerAction}</div>}
  </div>
);
