// One hue, light to dark, by share. Text switches to white where the background gets dark.
export const heatSteps = [
  { from: 0.8, classes: 'bg-blue-800 text-white' },
  { from: 0.65, classes: 'bg-blue-600 text-white' },
  { from: 0.5, classes: 'bg-blue-400 text-slate-900' },
  { from: 0.35, classes: 'bg-blue-300 text-slate-900' },
  { from: 0.2, classes: 'bg-blue-200 text-slate-900' },
  { from: 0.08, classes: 'bg-blue-100 text-slate-900' },
  { from: 0.02, classes: 'bg-blue-50 text-slate-900' },
  { from: 0, classes: 'bg-white text-slate-700' },
]

export const heat = (count: number, total: number) =>
  heatSteps.find(({ from }) => (total === 0 ? 0 : count / total) >= from)?.classes
