import { useState } from "react";
import {
  Settings, FileDigit, Filter, ChevronDown, ChevronRight, HardDrive,
  Link as LinkIcon, ShieldAlert, Layers, Clock, Code2, Server,
} from "lucide-react";
import { ConfigItem } from "./ConfigItem.jsx";
import { SegmentedControl } from "../controls/SegmentedControl.jsx";

export const ConfigPanel = ({ config, setConfig, isLocked }) => {
  const [showAdvanced, setShowAdvanced] = useState(false);

  return (
    <div className="bg-white dark:bg-gray-900 rounded-xl border border-gray-200 dark:border-gray-800 overflow-hidden shadow-sm dark:shadow-none">
      {/* HEADER */}
      <div className="p-4 border-b border-gray-200 dark:border-gray-800 flex items-center gap-2 text-gray-700 dark:text-gray-300">
        <Settings className="w-4 h-4" />{" "}
        <h3 className="font-semibold">Configuration</h3>
      </div>

      <div className="px-5 py-2">
        {/* TOTAL PAGE LIMIT */}
        <ConfigItem
          icon={FileDigit}
          title="Total Page Limit"
          description="Maximum number of unique pages to fetch during the crawl session."
          enabled={config.pageLimit.enabled}
          disabled={isLocked}
          onToggle={() =>
            !isLocked &&
            setConfig({
              ...config,
              pageLimit: {
                ...config.pageLimit,
                enabled: !config.pageLimit.enabled,
              },
            })
          }
          control={
            config.pageLimit.enabled && (
              <input
                type="number"
                min="1"
                value={config.pageLimit.value}
                onChange={(e) =>
                  setConfig({
                    ...config,
                    pageLimit: {
                      ...config.pageLimit,
                      value: Number(e.target.value),
                    },
                  })
                }
                disabled={isLocked}
                className="w-full h-9 bg-gray-50 dark:bg-gray-950 border border-gray-200 dark:border-gray-700 rounded-lg px-3 text-sm text-gray-900 dark:text-white focus:outline-none focus:border-indigo-500 transition-colors"
              />
            )
          }
        />

        {/* URL FILTER */}
        <ConfigItem
          icon={Filter}
          title="URL Filter"
          description="Restrict crawling to specific paths or file types using glob patterns."
          enabled={true}
          hideToggle={true}
          onToggle={() => {}}
          disabled={isLocked}
          control={
            <div className="flex flex-col md:flex-row gap-2">
              {/* Custom Select Box */}
              <div className="relative w-full md:w-1/3">
                <select
                  value={config.urlFilter.type}
                  onChange={(e) =>
                    setConfig({
                      ...config,
                      urlFilter: { ...config.urlFilter, type: e.target.value },
                    })
                  }
                  disabled={isLocked}
                  className="appearance-none w-full h-9 bg-gray-50 dark:bg-gray-950 border border-gray-200 dark:border-gray-700 rounded-lg pl-3 pr-10 text-sm text-gray-900 dark:text-white focus:outline-none focus:border-indigo-500 transition-colors"
                >
                  <option value="include">Include</option>
                  <option value="exclude">Exclude</option>
                </select>
                <div className="absolute inset-y-0 right-0 flex items-center px-2 pointer-events-none border-l border-gray-200 dark:border-gray-700 bg-gray-100 dark:bg-gray-800 rounded-r-lg">
                  <ChevronDown className="w-4 h-4 text-gray-500 dark:text-gray-400" />
                </div>
              </div>

              <input
                type="text"
                placeholder="doc/, blog/, *.pdf"
                value={config.urlFilter.pattern}
                onChange={(e) =>
                  setConfig({
                    ...config,
                    urlFilter: { ...config.urlFilter, pattern: e.target.value },
                  })
                }
                disabled={isLocked}
                className="w-full md:flex-1 h-9 bg-gray-50 dark:bg-gray-950 border border-gray-200 dark:border-gray-700 rounded-lg px-3 text-sm text-gray-900 dark:text-white focus:outline-none focus:border-indigo-500 placeholder:text-gray-400 dark:placeholder:text-gray-600 transition-colors"
              />
            </div>
          }
        />

        {/* ADVANCED TOGGLE */}
        <button
          onClick={() => setShowAdvanced(!showAdvanced)}
          className="flex items-center gap-2 text-xs font-semibold text-gray-500 hover:text-gray-700 dark:hover:text-gray-300 transition-colors w-full py-4 border-b border-gray-200/50 dark:border-gray-800/50"
        >
          {showAdvanced ? (
            <ChevronDown className="w-3 h-3" />
          ) : (
            <ChevronRight className="w-3 h-3" />
          )}
          Advanced Options
        </button>

        {/* ADVANCED SECTION */}
        {showAdvanced && (
          <div className="animate-in fade-in slide-in-from-top-2 duration-200">
            {/* MAX OUTPUT SIZE */}
            <ConfigItem
              icon={HardDrive}
              title="Max Output Size"
              description="Truncate the final Markdown output if it exceeds this limit in KB."
              enabled={config.sizeLimit.enabled}
              disabled={isLocked}
              onToggle={() =>
                !isLocked &&
                setConfig({
                  ...config,
                  sizeLimit: {
                    ...config.sizeLimit,
                    enabled: !config.sizeLimit.enabled,
                  },
                })
              }
              control={
                config.sizeLimit.enabled && (
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      min="100"
                      value={config.sizeLimit.value}
                      onChange={(e) =>
                        setConfig({
                          ...config,
                          sizeLimit: {
                            ...config.sizeLimit,
                            value: Number(e.target.value),
                          },
                        })
                      }
                      className="w-full h-9 bg-gray-50 dark:bg-gray-950 border border-gray-200 dark:border-gray-700 rounded-lg px-3 text-sm text-gray-900 dark:text-white focus:outline-none focus:border-indigo-500 transition-colors"
                      disabled={isLocked}
                    />
                    <span className="text-xs text-gray-500 font-medium">
                      KB
                    </span>
                  </div>
                )
              }
            />

            {/* LINKS PER PAGE */}
            <ConfigItem
              icon={LinkIcon}
              title="Limit Links per Page"
              description="Cap the number of new hyperlinks extracted from a single page."
              enabled={config.linksPerPage.enabled}
              disabled={isLocked}
              onToggle={() =>
                !isLocked &&
                setConfig({
                  ...config,
                  linksPerPage: {
                    ...config.linksPerPage,
                    enabled: !config.linksPerPage.enabled,
                  },
                })
              }
              control={
                config.linksPerPage.enabled && (
                  <input
                    type="number"
                    min="1"
                    value={config.linksPerPage.value}
                    onChange={(e) =>
                      setConfig({
                        ...config,
                        linksPerPage: {
                          ...config.linksPerPage,
                          value: Number(e.target.value),
                        },
                      })
                    }
                    className="w-full h-9 bg-gray-50 dark:bg-gray-950 border border-gray-200 dark:border-gray-700 rounded-lg px-3 text-sm text-gray-900 dark:text-white focus:outline-none focus:border-indigo-500 transition-colors"
                    disabled={isLocked}
                  />
                )
              }
            />

            {/* DISABLE STRICT TLS VERIFICATION */}
            <ConfigItem
              icon={ShieldAlert}
              title="Disable Strict TLS Verification"
              description="Allows scraping sites with untrusted or incomplete SSL certificate chains."
              enabled={!config.strictTLS}
              disabled={isLocked}
              onToggle={() =>
                !isLocked &&
                setConfig({
                  ...config,
                  strictTLS: !config.strictTLS,
                })
              }
            />

            {/* CRAWL DEPTH */}
            <ConfigItem
              icon={Layers}
              title="Crawl Depth"
              description="How many levels deep from the root URL to traverse."
              enabled={true}
              hideToggle={true}
              onToggle={() => {}}
              disabled={isLocked}
              control={
                <SegmentedControl
                  value={config.depth}
                  options={[
                    { label: "1", value: 1 },
                    { label: "2", value: 2 },
                    { label: "3", value: 3 },
                    { label: "4", value: 4 },
                    { label: "5", value: 5 },
                  ]}
                  onChange={(val) => setConfig({ ...config, depth: val })}
                  disabled={isLocked}
                />
              }
            />

            {/* DYNAMIC WAIT */}
            <ConfigItem
              icon={Clock}
              title="Dynamic Wait"
              description="Grace period for JavaScript execution before snapshotting the DOM."
              enabled={true}
              hideToggle={true}
              onToggle={() => {}}
              disabled={isLocked}
              control={
                <SegmentedControl
                  value={config.waitDuration}
                  options={[
                    { label: "0s", value: 0 },
                    { label: "2s", value: 2 },
                    { label: "5s", value: 5 },
                    { label: "8s", value: 8 },
                    { label: "10s", value: 10 },
                  ]}
                  onChange={(val) =>
                    setConfig({ ...config, waitDuration: val })
                  }
                  disabled={isLocked}
                />
              }
            />

            {/* INCLUDE API CONTENT */}
            <ConfigItem
              icon={Code2}
              title="Include API Content"
              description="Attempt to parse and include raw text from JSON/XML endpoints."
              enabled={config.includeApiContent}
              disabled={isLocked}
              onToggle={() =>
                !isLocked &&
                setConfig({
                  ...config,
                  includeApiContent: !config.includeApiContent,
                })
              }
              control={null} // No extra control needed
            />

            {/* CUSTOM PROXY */}
            <ConfigItem
              icon={Server}
              title="Custom Proxy Server"
              description="Use your own proxy to bypass CORS and headers."
              enabled={config.proxy.useCustom}
              disabled={isLocked}
              onToggle={() =>
                !isLocked &&
                setConfig({
                  ...config,
                  proxy: {
                    ...config.proxy,
                    useCustom: !config.proxy.useCustom,
                  },
                })
              }
              control={
                config.proxy.useCustom && (
                  <input
                    type="url"
                    pattern="https?://.*"
                    value={config.proxy.url}
                    onChange={(e) =>
                      setConfig({
                        ...config,
                        proxy: { ...config.proxy, url: e.target.value },
                      })
                    }
                    placeholder="http://my-proxy.com/api"
                    disabled={isLocked}
                    className="w-full h-9 bg-gray-50 dark:bg-gray-950 border border-gray-200 dark:border-gray-700 rounded-lg px-3 text-sm text-gray-900 dark:text-white focus:outline-none focus:border-indigo-500 invalid:border-red-500 focus:invalid:border-red-500 transition-colors"
                  />
                )
              }
              footerAction={
                config.proxy.useCustom && (
                  <a
                    href="/proxy-server-spec.html"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-indigo-600 dark:text-indigo-400 hover:text-indigo-500 dark:hover:text-indigo-300 underline transition-colors"
                  >
                    View Server Specification
                  </a>
                )
              }
            />
          </div>
        )}
      </div>
    </div>
  );
};
