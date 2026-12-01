const SIZES = ["micro", "small", "medium", "large", "xlarge"];

/** "db.r6g.16xlarge" → r6g, 4 + 16. Burstable families come first: they are the cheap ones. */
function rank(name: string) {
  const [, family = "", size = ""] = name.split(".");
  const times = /^(\d+)xlarge$/.exec(size)?.[1];
  return { family: `${family.startsWith("t") ? 0 : 1}${family}`, size: times ? 4 + Number(times) : SIZES.indexOf(size) };
}

export const sortClasses = (names: string[]) =>
  [...names].sort((a, b) => {
    const [x, y] = [rank(a), rank(b)];
    return x.family === y.family ? x.size - y.size : x.family < y.family ? -1 : 1;
  });

/** `current` is offered even if it can't be ordered any more. */
export const classOptions = (names: string[], current = "") =>
  sortClasses(current && !names.includes(current) ? [...names, current] : names).map((c) => ({ value: c, label: c }));
