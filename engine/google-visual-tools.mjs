/* Optional adapter for Google ADK. zx.js also exposes the same checks to any shell-capable agent. */
import { FunctionTool } from '@google/adk';
import { z } from 'zod/v4';
import { realpathSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import files from '../template/tools/lib/files.js';
import toolkit from '../template/tools/lib/visual.js';

const inspectSchema = z
  .object({
    manifest: z.string().min(1).describe('Course-relative path to the visual manifest, e.g. visuals/slope.json'),
    shots: z
      .string()
      .min(1)
      .optional()
      .describe('Optional directory for cropped screenshots and critic-bundle.json, relative to the course root')
  })
  .strict();

const emitSchema = z
  .object({
    manifest: z.string().min(1).describe('Course-relative path to the visual manifest, e.g. visuals/slope.json'),
    shots: z
      .string()
      .min(1)
      .optional()
      .describe('Optional directory for cropped screenshots and critic-bundle.json, relative to the course root'),
    out: z
      .string()
      .min(1)
      .optional()
      .describe('Write the figure to a course-relative path to keep large Base64 payloads out of the response.'),
    into: z.string().min(1).optional().describe('Replace the matching figure in this lesson.'),
    id: z.string().min(1).optional().describe('Target figure ID for into. Defaults to visual-<manifest.id>.'),
    inlineFigure: z.boolean().optional().describe('Include the full figure HTML in the response.'),
    inlineLibs: z
      .boolean()
      .optional()
      .describe('Embed libraries in the figure instead of sharing them with other figures.'),
    snapshot: z.boolean().optional().describe('Include an initial snapshot for print (enabled by default).')
  })
  .strict();

function resolveInside(root, rel, label) {
  if (!rel) return undefined;
  const target = resolve(root, rel);
  if (!files.isInside(root, target)) throw new Error(`${label} must be inside the course directory.`);
  return target;
}

export function createGoogleVisualTools(courseRoot) {
  const root = realpathSync(courseRoot);
  return [
    new FunctionTool({
      name: 'inspect_course_visual',
      description:
        'Replay interaction checks and inspect the layout in Chromium. Optionally save cropped screenshots and critic-bundle.json.',
      parameters: inspectSchema,
      execute: async ({ manifest, shots }) => {
        try {
          const shotsDir = resolveInside(root, shots, 'Screenshot directory');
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
      description: 'Validate a visual and write the resulting figure to a file or insert it into a lesson.',
      parameters: emitSchema,
      execute: async ({ manifest, shots, out, into, id, inlineFigure, inlineLibs = false, snapshot = true }) => {
        try {
          const shotsDir = resolveInside(root, shots, 'Screenshot directory');
          const outFile = resolveInside(root, out, 'Output file');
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
            toolkit.writeFigureFragment(root, out, figure, into);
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
    }),
    new FunctionTool({
      name: 'draw_course_svg',
      description:
        'Render lines, a state machine, an orthogonal projection or a timeline as wide and compact SVGs. Optionally replace the matching figure in a lesson.',
      parameters: z
        .object({ manifest: z.string().min(1), out: z.string().optional(), into: z.string().optional() })
        .strict(),
      execute: async ({ manifest, out, into }) => {
        try {
          return toolkit.drawFigure(root, manifest, { out, into });
        } catch (error) {
          return { ok: false, error: error.message };
        }
      }
    })
  ];
}
