import { DEFAULT_HOME_LAYOUT, moveItem, parseHomeLayout } from '../home-layout';

describe('Home layout', () => {
  it('uses the default order when nothing is saved or the value is broken', () => {
    expect(parseHomeLayout(null)).toEqual(DEFAULT_HOME_LAYOUT);
    expect(parseHomeLayout('not json')).toEqual(DEFAULT_HOME_LAYOUT);
  });

  it('keeps the saved order and visibility, and adds new sections at their default place', () => {
    const saved = JSON.stringify([
      { id: 'recent', visible: true },
      { id: 'actions', visible: false },
      { id: 'bogus', visible: true },
    ]);
    const layout = parseHomeLayout(saved);
    expect(layout.slice(0, 4)).toEqual([
      { id: 'captures', visible: true },
      { id: 'salary', visible: true },
      { id: 'recent', visible: true },
      { id: 'actions', visible: false },
    ]);
    expect(layout).toHaveLength(DEFAULT_HOME_LAYOUT.length);
  });

  it('moves a section up or down', () => {
    expect(moveItem(['a', 'b', 'c'], 2, -1)).toEqual(['a', 'c', 'b']);
    expect(moveItem(['a', 'b', 'c'], 0, -1)).toEqual(['a', 'b', 'c']);
  });
});
