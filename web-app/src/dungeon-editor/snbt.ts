/** Checks the compound/list/string grammar while editing. The game parses tag types and values. */
export function snbtProblem(text: string): string|null {
  if (!text.trim()) return null;
  let i = 0;
  const fail = (message: string): never => {
    throw new Error(`NBT 第 ${i + 1} 个字符：${message}`);
  };
  const peek = () => {
    while (i < text.length && /\s/.test(text[i])) i++;
    return text[i];
  };
  const take = (c: string) => {
    if (peek() !== c) fail('需要 ' + c);
    i++;
  };
  const word = () => {
    const quote = peek();
    if (quote === '"' || quote === '\'') {
      i++;
      while (i < text.length) {
        const c = text[i++];
        if (c === quote) return;
        if (c === '\\') {
          if (text[i] !== quote && text[i] !== '\\') fail('字符串转义无效');
          i++;
        }
      }
      fail('字符串缺少结束引号');
    }
    const start = i;
    while (i < text.length && /[a-z0-9.+_-]/i.test(text[i])) i++;
    if (i === start) fail('缺少名称或值');
  };
  const container = (object: boolean, depth: number) => {
    if (depth > 512) fail('嵌套过深');
    const end = object ? '}' : ']';
    take(object ? '{' : '[');
    if (!object && /^[BIL];/.test(text.slice(i, i + 2))) i += 2;
    while (peek() !== end) {
      if (object) {
        word();
        take(':');
      }
      const c = peek();
      if (c === '{' || c === '[')
        container(c === '{', depth + 1);
      else
        word();
      if (peek() === end) break;
      take(',');
    }
    take(end);
  };
  try {
    container(true, 0);
    if (peek() !== undefined) fail('结尾有多余内容');
    return null;
  } catch (error) {
    return (error as Error).message;
  }
}
