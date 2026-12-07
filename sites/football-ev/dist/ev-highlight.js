export const alignmentLabel = '正 EV · 符合預測';

export function isAlignedEV(fixture, selection, direction, value, now = Date.now()) {
  return fixture.status === 'PREEVENT' && Date.parse(fixture.kickOffTime) > now &&
    selection === direction && Number.isFinite(value) && value > 0;
}

export function alignmentBadge(text = alignmentLabel) {
  return `<span class="ev-alignment-badge">${text}</span>`;
}
