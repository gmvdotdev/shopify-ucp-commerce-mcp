import { z } from 'zod/v4';

const percent = z.number().min(0).max(100);
const schema = z.strictObject({
  ucpScore: percent.describe('Manifest readinessScore, 0–100.'),
  schemaCoverage: percent.describe('JSON-LD coverage percentage, 0–100.'),
  crawlerAccess: percent.describe('Allowed bot/path pairs as a percentage, 0–100.'),
  llmsTxtPresent: z.boolean().describe('Merchant confirms llms.txt is hosted.'),
  frictionScore: percent.describe('Checkout frictionScore, 0–100. Higher is worse.'),
});

function run(input) {
  const pillars = [];
  const roadmap = [];
  function add(name, score, weight, action) {
    const points = Math.round((weight * score) / 100);
    pillars.push({ name, score, weight, points });
    const estimatedGain = weight - points;
    if (estimatedGain) {
      const priority = estimatedGain >= 10 ? 'P0' : estimatedGain >= 5 ? 'P1' : 'P2';
      roadmap.push({ name, priority, estimatedGain, action });
    }
  }
  add(
    'ucp',
    input.ucpScore,
    25,
    'Resolve discovery, endpoint, tool and policy issues from the manifest linter.',
  );
  add(
    'schema',
    input.schemaCoverage,
    25,
    'Complete missing JSON-LD fields with verified product and offer facts.',
  );
  add(
    'crawlers',
    input.crawlerAccess,
    15,
    'Review blocked shopping paths against merchant policy before narrowing rules.',
  );
  add(
    'llmsTxt',
    input.llmsTxtPresent ? 100 : 0,
    10,
    'Generate, review and host the supplied merchant facts at /llms.txt.',
  );
  add(
    'checkout',
    100 - input.frictionScore,
    25,
    'Apply checkout blocker fixes in descending point order and retest.',
  );
  roadmap.sort((a, b) => b.estimatedGain - a.estimatedGain);
  const score = pillars.reduce((sum, p) => sum + p.points, 0);
  const grade = score >= 90 ? 'A' : score >= 80 ? 'B' : score >= 70 ? 'C' : score >= 60 ? 'D' : 'F';
  return { score, grade, pillars, roadmap };
}

export default {
  name: 'score_agentic_commerce_readiness',
  title: 'Score agentic commerce readiness',
  description:
    'Combine four offline metrics and confirmed llms.txt presence into a weighted score, grade, five pillars and prioritized point gains.',
  schema,
  run,
};
