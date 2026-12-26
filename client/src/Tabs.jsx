// Tabs as the ARIA guidelines describe them: Tab moves to the selected tab and
// then into its panel, the arrow keys move between tabs.

export function TabList({ tabs, selected, onSelect }) {
  function onKeyDown(event) {
    const index = tabs.findIndex((tab) => tab.id === selected);
    const last = tabs.length - 1;
    const next = {
      ArrowRight: index === last ? 0 : index + 1,
      ArrowLeft: index === 0 ? last : index - 1,
      Home: 0,
      End: last,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    onSelect(tabs[next].id);
    event.currentTarget.children[next].focus();
  }

  return (
    <div className="tabs" role="tablist" aria-label="Sections" onKeyDown={onKeyDown}>
      {tabs.map(({ id, name }) => (
        <button
          key={id}
          type="button"
          role="tab"
          id={`tab-${id}`}
          aria-controls={`panel-${id}`}
          aria-selected={id === selected}
          tabIndex={id === selected ? 0 : -1}
          onClick={() => onSelect(id)}
        >
          {name}
        </button>
      ))}
    </div>
  );
}

// A closed panel is invisible but keeps its place, because an element that is not
// displayed forgets how far it was scrolled.
export function Panel({ id, selected, children }) {
  return (
    <section
      className={`panel ${id} ${selected ? '' : 'closed'}`}
      role="tabpanel"
      id={`panel-${id}`}
      aria-labelledby={`tab-${id}`}
      tabIndex={0}
    >
      {children}
    </section>
  );
}
