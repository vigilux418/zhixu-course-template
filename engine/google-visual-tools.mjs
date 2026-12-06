/* Optional adapter for Google ADK. zx.js also exposes the same checks to any shell-capable agent. */
import { FunctionTool } from '@google/adk';
import { z } from 'zod/v4';
import { mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import files from '../template/tools/lib/files.js';
import toolkit from '../template/tools/lib/visual.js';

const inspectSchema = z
  .object({
    manifest: z.string().min(1).describe('课程目录内的图件清单相对路径，如 visuals/slope.json'),
    shots: z.string().min(1).optional().describe('可选：保存裁切截图与 critic-bundle.json 的课程内相对目录')
  })
  .strict();

const emitSchema = z
  .object({
    manifest: z.string().min(1).describe('课程目录内的图件清单相对路径，如 visuals/slope.json'),
    shots: z.string().min(1).optional().describe('可选：保存裁切截图与 critic-bundle.json 的课程内相对目录'),
    out: z
      .string()
      .min(1)
      .optional()
      .describe('推荐：将生成的 figure 写入课程内相对文件，避免把大段 Base64 送入上下文'),
    into: z.string().min(1).optional().describe('可选：直接替换讲义 HTML 中对应 id 的 <figure> 占位'),
    id: z.string().min(1).optional().describe('配合 into 使用的目标 figure id，默认 visual-<manifest.id>'),
    inlineFigure: z.boolean().optional().describe('仅在需要把 figure HTML 原文直接放进返回值时设为 true'),
    inlineLibs: z
      .boolean()
      .optional()
      .describe('兼容选项：是否把共享库直接内联进单个 figure（默认按 data-visual-libs 共享）'),
    snapshot: z.boolean().optional().describe('是否附带首屏静态打印快照（默认 true）')
  })
  .strict();

function resolveInside(root, rel, label) {
  if (!rel) return undefined;
  const target = resolve(root, rel);
  if (!files.isInside(root, target)) throw new Error(`${label}必须位于课程目录内`);
  return target;
}

export function createGoogleVisualTools(courseRoot) {
  const root = realpathSync(courseRoot);
  return [
    new FunctionTool({
      name: 'inspect_course_visual',
      description: '在本机 Chromium 中回放课程交互图的行为检查与版面体检，可选输出裁切截图与 critic-bundle.json。',
      parameters: inspectSchema,
      execute: async ({ manifest, shots }) => {
        try {
          const shotsDir = resolveInside(root, shots, '截图目录');
          const visual = toolkit.readVisual(root, manifest);
          const { snapshot, ...report } = await toolkit.inspectVisual(visual, { shots: shotsDir });
          return report;
        } catch (error) {
          return { ok: false, error: error.message };
        }
      }
    }),
    new FunctionTool({
      name: 'emit_course_visual',
      description: '重新验收课程交互图；通过后优先写入 out 文件或替换讲义占位，避免把大段 Base64 直接塞进上下文。',
      parameters: emitSchema,
      execute: async ({ manifest, shots, out, into, id, inlineFigure, inlineLibs = false, snapshot = true }) => {
        try {
          const shotsDir = resolveInside(root, shots, '截图目录');
          const outFile = resolveInside(root, out, '输出文件');
          const visual = toolkit.readVisual(root, manifest, { inlineLibs });
          const { snapshot: snapUri, ...report } = await toolkit.inspectVisual(visual, {
            shots: shotsDir,
            captureSnapshot: snapshot
          });
          if (!report.ok) return report;
          const figureId = id || `visual-${visual.id}`;
          const figure = toolkit.visualFigure(visual, { snapshot: snapUri, id: figureId });
          const response = {
            ...report,
            figureId,
            figureBytes: Buffer.byteLength(figure)
          };
          if (outFile) {
            mkdirSync(dirname(outFile), { recursive: true });
            writeFileSync(outFile, `${figure}\n`, 'utf8');
            response.out = relative(root, outFile).replace(/\\/g, '/');
          }
          if (into) {
            response.into = toolkit.writeVisualIntoLesson(root, into, figure, response.figureId);
          }
          if (inlineFigure || (!outFile && !into)) {
            response.figure = figure;
          }
          return response;
        } catch (error) {
          return { ok: false, error: error.message };
        }
      }
    })
  ];
}
