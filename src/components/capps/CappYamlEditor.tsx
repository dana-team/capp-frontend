import React from "react";
import { WarningCircle } from "@phosphor-icons/react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { CodeEditor } from "@/components/editor";
import { Sheet } from "@/components/layout/Sheet";

interface CappYamlEditorProps {
  handleYamlChange: (value: string) => void;
  yamlContent: string;
  yamlError: string;
}

export const CappYamlEditor: React.FC<CappYamlEditorProps> = ({
  handleYamlChange,
  yamlContent,
  yamlError,
}) => {
  const lineCount = yamlContent.split("\n").length;


  return (
    <div className="flex flex-col gap-2">
      <Sheet className="overflow-hidden">
        <div className="flex items-center justify-between border-b border-border-subtle px-5 py-3">
          <span className="font-sans text-[13px] font-medium text-text-secondary">
            YAML Editor
          </span>
          <span className="font-mono text-xs tabular-nums text-text-muted">{lineCount} lines</span>
        </div>
        <CodeEditor
          height="min(70vh, 720px)"
          value={yamlContent}
          onChange={handleYamlChange}
        />
      </Sheet>
      {yamlError && (
        <Alert variant="destructive">
          <WarningCircle className="h-4 w-4" />
          <AlertDescription>YAML parse error: {yamlError}</AlertDescription>
        </Alert>
      )}
    </div>
  );
};
