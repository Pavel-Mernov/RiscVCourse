export type InlinePart =
    | string
    | { code: string }
    | { bold: string }
    | { url: string };

type BlockPart =
    | string
    | { code: string; language?: string }
    | { heading: string; level: number }
    | { plain: string }
    | { ul: UlItem[] };

type UlItem =
    | string
    | InlinePart[]
    | { code: string };

export function parseText(input: string): BlockPart[] {
    const lines = input.split(/\r?\n/);

    const result: BlockPart[] = [];

    let i = 0;

    while (i < lines.length) {
        const line = lines[i].trim();

        // пустая строка
        if (!line) {
            i++;
            continue;
        }

        const fence = /^(`{3,})([\w.+#-]*)$/.exec(line);
        if (fence) {
            const codeLines: string[] = [];
            i++;
            while (i < lines.length) {
                const closing = /^(`{3,})$/.exec(lines[i].trim());
                if (closing && closing[1].length >= fence[1].length) break;
                codeLines.push(lines[i++]);
            }
            result.push({ code: codeLines.join("\n"), language: fence[2] || undefined });
            i++;
            continue;
        }

        const heading = /^(#{1,6})\s+(.+)$/.exec(line);
        if (heading) {
            result.push(heading[1] === "##"
                ? { plain: heading[2] }
                : { heading: heading[2], level: Math.max(2, heading[1].length) });
            i++;
            continue;
        }

        // multiline code block
        if (line.startsWith("<code>")) {
            const codeLines: string[] = [];

            let first = line.replace(/^<code>/, "");

            // однострочный <code>...</code>
            if (first.includes("</code>")) {
                const [content] = first.split("</code>");

                result.push({
                    code: content.trim()
                });

                i++;
                continue;
            }

            // многострочный
            if (first.trim()) {
                codeLines.push(first);
            }

            i++;

            while (i < lines.length) {
                const current = lines[i];

                if (current.includes("</code>")) {
                    const before = current.split("</code>")[0];

                    if (before.length) {
                        codeLines.push(before);
                    }

                    break;
                }

                codeLines.push(current);

                i++;
            }

            result.push({
                code: codeLines.join("\n").trim()
            });

            i++;
            continue;
        }

        // UL block
        if (line.startsWith("* ")) {
            const items: UlItem[] = [];

            while (
                i < lines.length &&
                lines[i].trim().startsWith("* ")
            ) {
                const rawItem = lines[i]
                    .trim()
                    .slice(2);

                // multiline code item
                if (rawItem === "<code>") {
                    const codeLines: string[] = [];

                    i++;

                    while (i < lines.length) {
                        const current = lines[i];

                        if (current.includes("</code>")) {
                            const before = current.split("</code>")[0];

                            if (before.length) {
                                codeLines.push(before);
                            }

                            break;
                        }

                        codeLines.push(current);

                        i++;
                    }

                    items.push({
                        code: codeLines.join("\n").trim()
                    });

                    i++;
                    continue;
                }

                const parsedInline = parseInline(rawItem);

                items.push(parsedInline);

                i++;
            }

            result.push({
                ul: items
            });

            continue;
        }

        // обычный текст
        result.push(line);

        i++;
    }

    return result;
}

export function parseInline(text: string): InlinePart[] {
    const result: InlinePart[] = [];

    const regex = /<code>(.*?)<\/code>|`([^`]+)`|\*\*(.+?)\*\*|(https?:\/\/[^\s<>]+)/g;

    let lastIndex = 0;

    for (const match of text.matchAll(regex)) {
        const index = match.index ?? 0;

        const before = text.slice(lastIndex, index);

        if (before) {
            result.push(before);
        }

        if (match[1] !== undefined) result.push({ code: match[1].trim() });
        else if (match[2] !== undefined) result.push({ code: match[2] });
        else if (match[3] !== undefined) result.push({ bold: match[3] });
        else result.push({ url: match[4] });

        lastIndex = index + match[0].length;
    }

    const tail = text.slice(lastIndex);

    if (tail) {
        result.push(tail);
    }

    return result;
}
