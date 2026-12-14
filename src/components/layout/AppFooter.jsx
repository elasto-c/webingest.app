export function AppFooter() {
  return (
    <footer className="py-4 mt-auto">
      <div className="max-w-7xl mx-auto px-4 flex justify-center">
        <span className="text-sm text-gray-500 dark:text-gray-500 font-mono">
          v{__APP_VERSION__}
        </span>
      </div>
    </footer>
  );
}
