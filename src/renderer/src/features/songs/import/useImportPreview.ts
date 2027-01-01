import {useEffect, useRef, useState} from 'react';
import type {LlpApi} from '@contracts/ipc/api';
import type {
  TextImportOptions,
  TextImportPreviewResult,
  TextImportSource,
} from '@core/schema/songs/textImport';
import {type Notice, warningNotice} from '@renderer/ui/popups/notices';
import {createLatestRunner} from '@renderer/platform/latestRunner';

function isEmptyFile(
  source: TextImportSource,
  result: TextImportPreviewResult,
): boolean {
  return (
    source.source === 'file' && !result.ok && result.error.reason === 'empty'
  );
}

/**
 * Asks for the preview of an import for `source` and `options` and keeps only
 * the answer to the latest ask; returns the draft, whether the answer is
 * pending, and whether the split symbol is missing.
 */
export function useImportPreview({
  api,
  source,
  options,
  onProblem,
}: {
  readonly api: LlpApi['textImport'];
  readonly source: TextImportSource;
  readonly options: TextImportOptions;
  readonly onProblem: (notice: Notice) => void;
}) {
  const [runner] = useState(createLatestRunner);
  const reportedEmptyFile = useRef<TextImportSource | null>(null);
  const [reply, setReply] = useState<{
    readonly source: TextImportSource;
    readonly options: TextImportOptions;
    readonly result: TextImportPreviewResult;
  } | null>(null);
  const invalidSymbol = options.split === 'symbol' && !options.symbol?.trim();
  useEffect(() => {
    if (invalidSymbol) return;
    let active = true;
    const isActive = (): boolean => active;
    const report = (emptyFile = false): void => {
      if (emptyFile && reportedEmptyFile.current === source) return;
      reportedEmptyFile.current = emptyFile ? source : null;
      onProblem(
        warningNotice(
          'text-import:preview',
          emptyFile
            ? '파일에 가져올 내용이 없습니다.'
            : '가져올 내용을 미리 볼 수 없습니다.',
        ),
      );
    };
    runner.submit(async () => {
      if (!isActive()) return;
      try {
        const result = await api.preview({source, options});
        if (!isActive()) return;
        setReply({source, options, result});
        if (result.ok) {
          reportedEmptyFile.current = null;
        } else {
          report(isEmptyFile(source, result));
        }
      } catch (cause: unknown) {
        console.error('Text import preview failed:', cause);
        if (isActive()) {
          setReply({
            source,
            options,
            result: {
              ok: false,
              error: {reason: 'invalid', message: 'Preview unavailable'},
            },
          });
          report();
        }
      }
    });
    return () => {
      active = false;
    };
  }, [api, source, options, onProblem, runner, invalidSymbol]);
  const result =
    !invalidSymbol && reply?.source === source && reply.options === options
      ? reply.result
      : null;
  return {
    draft: result?.ok ? result.value : null,
    emptyFile: result !== null && isEmptyFile(source, result),
    pending: !invalidSymbol && result === null,
    invalidSymbol,
  };
}
