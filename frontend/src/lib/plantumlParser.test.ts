import { describe, expect, it } from 'vitest';
import { extractClassRefs, parsePlantUML, stereotypeTokens } from './plantumlParser';
import {
  generateActivity,
  generateClass_,
  generateComponent,
  generateMindmap,
  generatePlantUML,
  generateSequence,
  generateState,
  generateUseCase,
} from './plantumlCodegen';
import type {
  ActivityDiagram,
  ClassDiagram,
  ComponentDiagram,
  MindmapDiagram,
  SequenceDiagram,
  StateDiagram,
  UseCaseDiagram,
  VisualDiagram,
} from './visualModel';

describe('extractClassRefs', () => {
  it('separates pp- tokens from the semantic stereotype and keeps order', () => {
    expect(extractClassRefs(['Service', 'pp-Warn', 'pp-muted']))
      .toEqual({ stereotype: 'Service', classes: ['warn', 'muted'] });
  });

  it('accepts an uppercase prefix and de-dupes after lowercasing', () => {
    expect(extractClassRefs(['PP-Warn', 'pp-warn'])).toEqual({ classes: ['warn'] });
  });

  it('leaves unknown stereotypes out of the class list', () => {
    expect(extractClassRefs(['foo', 'bar'])).toEqual({ stereotype: 'foo', classes: [] });
  });

  it('splits a captured token run', () => {
    expect(stereotypeTokens(' <<Service>> <<pp-warn>>')).toEqual(['Service', 'pp-warn']);
    expect(stereotypeTokens(undefined)).toEqual([]);
  });
});

describe('parsing class references per diagram type', () => {
  it('sequence participants', () => {
    const parsed = parsePlantUML('@startuml\nparticipant "Alice" as A <<pp-warn>>\nA -> A: hi\n@enduml') as SequenceDiagram;
    expect(parsed.participants[0]).toMatchObject({ name: 'Alice', alias: 'A', classes: ['warn'] });
  });

  it('class elements keep their semantic stereotype separate', () => {
    const parsed = parsePlantUML('@startuml\nclass "Service" <<Service>> <<pp-warn>> #FF0000 {\n}\n@enduml') as ClassDiagram;
    expect(parsed.classes[0]).toMatchObject({ name: 'Service', stereotype: 'Service', classes: ['warn'], color: '#FF0000' });
  });

  it('class elements with no stereotype and no classes stay unchanged', () => {
    const parsed = parsePlantUML('@startuml\nclass "Service" {\n}\n@enduml') as ClassDiagram;
    expect(parsed.classes[0].classes).toBeUndefined();
    expect(parsed.classes[0].stereotype).toBeUndefined();
  });

  it('bracketed and keyword component elements', () => {
    const parsed = parsePlantUML('@startuml\n[Api] as api <<pp-warn>> #FF0000\ncomponent "Db" as db <<pp-muted>>\n@enduml') as ComponentDiagram;
    expect(parsed.elements[0]).toMatchObject({ name: 'Api', alias: 'api', classes: ['warn'], color: '#FF0000' });
    expect(parsed.elements[1]).toMatchObject({ name: 'Db', classes: ['muted'] });
  });

  it('activity actions put the refs after the semicolon', () => {
    const parsed = parsePlantUML('@startuml\nstart\n:Do it; <<pp-warn>>\nstop\n@enduml') as ActivityDiagram;
    const action = parsed.nodes.find(n => n.kind === 'action');
    expect(action).toMatchObject({ label: 'Do it', classes: ['warn'] });
  });

  it('state nodes keep choice/fork/join as the kind', () => {
    const parsed = parsePlantUML('@startuml\nstate "Pick" as s1 <<choice>> <<pp-warn>>\n@enduml') as StateDiagram;
    expect(parsed.nodes[0]).toMatchObject({ kind: 'choice', classes: ['warn'] });
  });

  it('use case nodes', () => {
    const parsed = parsePlantUML('@startuml\nusecase "Login" as u1 <<pp-warn>>\n@enduml') as UseCaseDiagram;
    expect(parsed.nodes[0]).toMatchObject({ kind: 'usecase', label: 'Login', classes: ['warn'] });
  });

  it('mindmap nodes strip the token group from the label', () => {
    const parsed = parsePlantUML('@startmindmap\n* Root\n** Child <<pp-warn>>\n@endmindmap') as MindmapDiagram;
    const child = parsed.nodes.find(n => n.label === 'Child');
    expect(child).toMatchObject({ classes: ['warn'] });
  });
});

describe('round trip', () => {
  const cases: Array<[string, () => string, (parsed: VisualDiagram) => { classes?: string[] } | undefined]> = [
    ['sequence', () => generateSequence({
      type: 'sequence',
      participants: [{ id: 'p', kind: 'participant', name: 'Alice', classes: ['warn'] }],
      messages: [{ id: 'm', from: 'p', to: 'p', label: 'hi', style: '->' }],
      groups: [],
    }), (parsed) => (parsed as SequenceDiagram).participants[0]],
    ['class', () => generateClass_({
      type: 'class',
      classes: [{ id: 'c1', kind: 'class', name: 'Service', stereotype: 'Service', classes: ['warn'], members: [] }],
      relationships: [],
    }), (parsed) => (parsed as ClassDiagram).classes[0]],
    ['component', () => generateComponent({
      type: 'component',
      elements: [{ id: 'e', kind: 'component', name: 'Api', classes: ['warn'] }],
      links: [],
    }), (parsed) => (parsed as ComponentDiagram).elements[0]],
    ['activity', () => generateActivity({
      type: 'activity',
      nodes: [
        { id: 's', kind: 'start', label: '' },
        { id: 'a', kind: 'action', label: 'Do it', classes: ['warn'] },
        { id: 'e', kind: 'stop', label: '' },
      ],
      edges: [{ id: '1', from: 's', to: 'a' }, { id: '2', from: 'a', to: 'e' }],
    }), (parsed) => (parsed as ActivityDiagram).nodes.find(n => n.kind === 'action')],
    ['state', () => generateState({
      type: 'state',
      nodes: [{ id: 's', kind: 'choice', label: 'Pick', classes: ['warn'] }],
      transitions: [],
    }), (parsed) => (parsed as StateDiagram).nodes[0]],
    ['usecase', () => generateUseCase({
      type: 'usecase',
      nodes: [
        { id: 'a', kind: 'actor', label: 'User', classes: ['warn'] },
        { id: 'u', kind: 'usecase', label: 'Login', classes: ['muted'] },
      ],
      links: [{ id: 'l', from: 'a', to: 'u', kind: 'association' }],
    }), (parsed) => (parsed as UseCaseDiagram).nodes.find(n => n.kind === 'usecase')],
    ['mindmap', () => generateMindmap({
      type: 'mindmap',
      nodes: [
        { id: 'r', label: 'Root', depth: 0, parent: null, classes: ['warn'] },
        { id: 'c', label: 'Child', depth: 1, parent: 'r', classes: ['muted'] },
      ],
    }), (parsed) => (parsed as MindmapDiagram).nodes.find(n => n.label === 'Child')],
  ];

  for (const [name, generate, pick] of cases) {
    it(`preserves classes for ${name}`, () => {
      const source = generate();
      const parsed = parsePlantUML(source);
      expect(parsed).not.toBeNull();
      expect(pick(parsed as VisualDiagram)).toMatchObject({ classes: name === 'usecase' ? ['muted'] : name === 'mindmap' ? ['muted'] : ['warn'] });
    });
  }

  it('keeps a semantic stereotype and the class list apart through a class round trip', () => {
    const source = generateClass_({
      type: 'class',
      classes: [{ id: 'c1', kind: 'interface', name: 'IFoo', stereotype: 'Service', classes: ['warn', 'muted'], members: [] }],
      relationships: [],
    });
    const parsed = parsePlantUML(source) as ClassDiagram;
    expect(parsed.classes[0].stereotype).toBe('Service');
    expect(parsed.classes[0].classes).toEqual(['warn', 'muted']);
  });
});

describe('style sheet round trip', () => {
  it('keeps style sheets and legacy directives in source order', () => {
    const sheet = "' PlantPad Style: START\nskinparam roundcorner 6\n<style>\narrow { LineColor #123456 }\n</style>\n' PlantPad Style: END";
    const prelude = `${sheet}\n  skinparam ArrowColor #654321`;
    for (const body of ['class Example', 'participant Example', 'component Example']) {
      const parsed = parsePlantUML(`@startuml\n${prelude}\n${body}\n@enduml`);
      expect(generatePlantUML(parsed!)).toContain(prelude);
    }
  });

  it.each([
    ['class', 'class Example'],
    ['sequence', 'participant Alice\nparticipant Bob\nAlice -> Bob: hello'],
  ])('preserves style sheets verbatim in a %s diagram', (type, body) => {
    const sheet = '  <style>\n    element { class { FontName "Arial" } }  \n\n  </style>\n<style>arrow { LineColor #123456 }</style>';
    const parsed = parsePlantUML(`@startuml\ntitle Example\n${sheet}\n${body}\n@enduml`);
    expect(parsed?.type).toBe(type);
    expect(generatePlantUML(parsed!)).toContain(`title Example\n\n${sheet}\n`);
  });
});
