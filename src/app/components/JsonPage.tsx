import * as React from "react";
import { useState, useEffect } from "react";

interface JsonPageProps {
  selectedNode?: any;
  nodeArray?: any[];
}

const JsonPage: React.FC<JsonPageProps> = () => {
  const [jsonData, setJsonData] = useState<string>("");
  const [copyFeedback, setCopyFeedback] = useState<boolean>(false);
  const [isLoading, setIsLoading] = useState<boolean>(false);

  useEffect(() => {
    // Request page JSON data from the plugin
    setIsLoading(true);
    parent.postMessage(
      {
        pluginMessage: {
          type: "fetch-page-json",
          useSelection: true
        }
      },
      "*"
    );

    // Listen for the response
    const handleMessage = (event: any) => {
      const { type, dataString, error } = event.data.pluginMessage;
      if (type === "page-json-fetched") {
        setJsonData(dataString || "");
        setIsLoading(false);
      } else if (type === "page-json-error") {
        setJsonData(
          JSON.stringify(
            { error: error || "Failed to fetch JSON data" },
            null,
            2
          )
        );
        setIsLoading(false);
      }
    };

    window.addEventListener("message", handleMessage);
    return () => window.removeEventListener("message", handleMessage);
  }, []);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(jsonData);
      setCopyFeedback(true);
      setTimeout(() => setCopyFeedback(false), 2000);
    } catch (error) {
      console.error("Failed to copy:", error);
    }
  };

  return (
    <div className="json-page-wrapper">
      <div className="json-header">
        <h3>JSON Data</h3>
        <p>当前选中对象的JSON数据，可用于AI生成UI</p>
      </div>

      <div className="json-toolbar">
        <button className="button button--primary" onClick={handleCopy}>
          {copyFeedback ? "✓ 已复制" : "复制JSON"}
        </button>
      </div>

      <div className="json-container">
        <pre className="json-content">
          <code>{isLoading ? "Loading JSON data..." : jsonData}</code>
        </pre>
      </div>

      <div className="json-info">
        <p>💡 提示：使用此JSON数据提供给AI助手以生成UI代码</p>
      </div>
    </div>
  );
};

export default JsonPage;
