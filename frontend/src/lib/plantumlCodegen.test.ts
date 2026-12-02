import { describe, expect, it } from 'vitest';
import {
  classRefs,
  generateActivity,
  generateClass_,
  generateComponent,
  generateGantt,
  generateMindmap,
  generateSequence,
  generateState,
  generateUseCase,
} from './plantumlCodegen';

describe('classRefs', () => {
  it('returns an empty string when there are no classes', () => {
    expect(classRefs({})).toBe('');
    expect(classRefs({ classes: [] })).toBe('');
  });

  it('emits one token per class in element order, with the pp- prefix', () => {
    expect(classRefs({ classes: ['warn', 'muted'] })).toBe(' <<pp-warn>> <<pp-muted>>');
  });

  it('normalises and de-dupes before emitting, and skips invalid names', () => {
    expect(classRefs({ classes: [' WARN ', 'warn', 'bad name', 'muted'] }))
      .toBe(' <<pp-warn>> <<pp-muted>>');
  });
});

describe('sequence participants', () => {
  it('serializes identically without classes', () => {
    const source = generateSequence({
      type: 'sequence',
      participants: [{ id: 'p1', kind: 'participant', name: 'Alice', alias: 'A' }],
      messages: [],
      groups: [],
    });
    expect(source).toBe('@startuml\n\nparticipant "Alice" as A\n\n\n@enduml');
  });

  it('places class refs after the alias and before the inline colour', () => {
    const source = generateSequence({
      type: 'sequence',
      participants: [{ id: 'p1', kind: 'participant', name: 'Alice', alias: 'A', classes: ['warn', 'muted'], color: '#FF0000' }],
      messages: [],
      groups: [],
    });
    expect(source).toContain('participant "Alice" as A <<pp-warn>> <<pp-muted>> #FF0000');
  });
});

describe('class elements', () => {
  const base = {
    type: 'class' as const,
    classes: [{ id: 'c1', kind: 'class' as const, name: 'Service', members: [] }],
    relationships: [],
  };

  it('serializes identically without classes', () => {
    expect(generateClass_(base)).toBe('@startuml\n\nclass "Service" {\n}\n\n\n@enduml');
  });

  it('keeps the semantic stereotype first, then class refs, then colour', () => {
    const source = generateClass_({
      ...base,
      classes: [{ id: 'c1', kind: 'class', name: 'Service', stereotype: 'Service', classes: ['warn', 'muted'], color: '#FF0000', members: [] }],
    });
    expect(source).toContain('class "Service" <<Service>> <<pp-warn>> <<pp-muted>> #FF0000 {');
  });

  it('serializes a document with a shared class and a per-element class', () => {
    const source = generateClass_({
      type: 'class',
      classes: [
        { id: 'c1', kind: 'class', name: 'Payment', classes: ['warn'], members: [] },
        { id: 'c2', kind: 'class', name: 'Audit', classes: ['warn'], members: [] },
        { id: 'c3', kind: 'class', name: 'Logger', classes: ['muted'], members: [] },
        { id: 'c4', kind: 'class', name: 'Plain', members: [] },
      ],
      relationships: [],
    });
    expect(source).toContain('class "Payment" <<pp-warn>> {\n}');
    expect(source).toContain('class "Audit" <<pp-warn>> {\n}');
    expect(source).toContain('class "Logger" <<pp-muted>> {\n}');
    expect(source).toContain('class "Plain" {\n}');
    expect(source.split('\n').filter(line => line.includes('<<pp-warn>>'))).toHaveLength(2);
    expect(source.split('\n').filter(line => line.includes('<<pp-muted>>'))).toHaveLength(1);
  });
});

describe('component elements', () => {
  it('serializes identically without classes', () => {
    const source = generateComponent({
      type: 'component',
      elements: [{ id: 'e1', kind: 'component', name: 'Api', alias: 'api' }],
      links: [],
    });
    expect(source).toBe('@startuml\n\n[Api] as api\n\n\n@enduml');
  });

  it('emits refs before the inline colour on bracketed and keyword forms', () => {
    const source = generateComponent({
      type: 'component',
      elements: [
        { id: 'e1', kind: 'component', name: 'Api', alias: 'api', classes: ['warn'], color: '#FF0000' },
        { id: 'e2', kind: 'database', name: 'Db', alias: 'db', classes: ['muted'] },
      ],
      links: [],
    });
    expect(source).toContain('[Api] as api <<pp-warn>> #FF0000');
    expect(source).toContain('database "Db" as db <<pp-muted>>');
  });

  it('emits refs on a package with children and never on C4 macros', () => {
    const source = generateComponent({
      type: 'component',
      elements: [
        { id: 'pkg', kind: 'package', name: 'Core', classes: ['warn'] },
        { id: 'child', kind: 'component', name: 'Api', parent: 'pkg' },
        { id: 'p1', kind: 'person', name: 'User', alias: 'u' },
      ],
      links: [],
    });
    expect(source).toContain('package "Core" <<pp-warn>> {');
    expect(source).toContain('  [Api]');
    expect(source).toContain('Person(u, "User")');
    expect(source).not.toContain('Person(u, "User") <<');
  });
});

describe('activity actions', () => {
  it('serializes identically without classes', () => {
    const source = generateActivity({
      type: 'activity',
      nodes: [
        { id: 's', kind: 'start', label: '' },
        { id: 'a', kind: 'action', label: 'Do it' },
        { id: 'e', kind: 'stop', label: '' },
      ],
      edges: [{ id: '1', from: 's', to: 'a' }, { id: '2', from: 'a', to: 'e' }],
    });
    expect(source).toBe('@startuml\n\nstart\n:Do it;\nstop\n\n@enduml');
  });

  it('puts the refs after the semicolon', () => {
    const source = generateActivity({
      type: 'activity',
      nodes: [
        { id: 's', kind: 'start', label: '' },
        { id: 'a', kind: 'action', label: 'Do it', classes: ['warn'] },
        { id: 'e', kind: 'stop', label: '' },
      ],
      edges: [{ id: '1', from: 's', to: 'a' }, { id: '2', from: 'a', to: 'e' }],
    });
    expect(source).toContain(':Do it; <<pp-warn>>');
  });
});

describe('state nodes', () => {
  it('serializes identically without classes', () => {
    const source = generateState({
      type: 'state',
      nodes: [{ id: 's1', kind: 'state', label: 'Idle' }],
      transitions: [],
    });
    expect(source).toBe('@startuml\n\nstate "Idle" as s1\n\n\n@enduml');
  });

  it('keeps the kind stereotype before the class refs', () => {
    const source = generateState({
      type: 'state',
      nodes: [{ id: 's1', kind: 'choice', label: 'Pick', classes: ['warn'] }],
      transitions: [],
    });
    expect(source).toContain('state "Pick" as s1 <<choice>> <<pp-warn>>');
  });
});

describe('use case nodes', () => {
  it('serializes identically without classes', () => {
    const source = generateUseCase({
      type: 'usecase',
      nodes: [
        { id: 'a', kind: 'actor', label: 'User' },
        { id: 'u', kind: 'usecase', label: 'Login' },
      ],
      links: [{ id: 'l', from: 'a', to: 'u', kind: 'association' }],
    });
    expect(source).toBe('@startuml\n\n\n:User: --> (Login)\n\n@enduml');
  });

  it('generates a declaration with an alias for nodes that only have classes', () => {
    const source = generateUseCase({
      type: 'usecase',
      nodes: [
        { id: 'a', kind: 'actor', label: 'User', classes: ['warn'] },
        { id: 'u', kind: 'usecase', label: 'Login', classes: ['muted'] },
      ],
      links: [{ id: 'l', from: 'a', to: 'u', kind: 'association' }],
    });
    expect(source).toContain('actor "User" as a1 <<pp-warn>>');
    expect(source).toContain('usecase "Login" as u1 <<pp-muted>>');
    expect(source).toContain('a1 --> u1');
  });
});

describe('mindmap nodes', () => {
  it('serializes identically without classes', () => {
    const source = generateMindmap({
      type: 'mindmap',
      nodes: [
        { id: 'r', label: 'Root', depth: 0, parent: null },
        { id: 'c', label: 'Child', depth: 1, parent: 'r' },
      ],
    });
    expect(source).toBe('@startmindmap\n\n* Root\n** Child\n\n@endmindmap');
  });

  it('appends refs after the label, including on the root', () => {
    const source = generateMindmap({
      type: 'mindmap',
      nodes: [
        { id: 'r', label: 'Root', depth: 0, parent: null, classes: ['warn'] },
        { id: 'c', label: 'Child', depth: 1, parent: 'r', classes: ['muted'] },
      ],
    });
    expect(source).toContain('* Root <<pp-warn>>');
    expect(source).toContain('** Child <<pp-muted>>');
  });
});

describe('gantt tasks', () => {
  it('are unchanged and carry no class refs', () => {
    const source = generateGantt({
      type: 'gantt',
      tasks: [{ id: 't1', label: 'Task', durationDays: 3 }],
    });
    expect(source).toContain('[Task] lasts 3 days');
    expect(source).not.toContain('<<pp-');
  });
});
