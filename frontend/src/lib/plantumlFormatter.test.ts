import { describe, expect, it } from 'vitest';
import { formatPlantUml } from './plantumlFormatter';

describe('style sheet formatting', () => {
  it('keeps plain style regions byte-for-byte, even inside diagram braces', () => {
    const sheet = '<style>\r\n element {\r\n\r\n\r\n  FontSize 13  \r\n }\r\n</style>';
    const input = `@startuml\npackage Example {\n${sheet}\nclass Sample\n}\n@enduml`;
    expect(formatPlantUml(input).source).toBe(input.replace('class Sample', '  class Sample'));
  });

  it('preserves generated markers and kept lines, and still sorts and dedupes legacy skinparams', () => {
    const sheet = "  ' PlantPad generated style: START  \n  skinparam padding 4  \n<style>\nroot { FontSize 13 }\n</style>\n ' PlantPad generated style: END";
    const input = `@startuml\nskinparam shadowing false\nskinparam padding 3\n${sheet}\nskinparam shadowing true\nclass Sample\n@enduml`;
    const formatted = formatPlantUml(input);
    expect(formatted.source).toBe(`@startuml\nskinparam padding 3\nskinparam shadowing true\n\n${sheet}\nclass Sample\n@enduml`);
    expect(formatted.stats.duplicateSkinparamsRemoved).toBe(1);
  });
});
