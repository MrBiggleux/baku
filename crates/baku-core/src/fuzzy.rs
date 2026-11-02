//! Fuzzy matching of file paths for "Go to file" (issue #41): the letters of the query in
//! order, anywhere in the path, scored so that the file a developer means comes first:
//!
//! - letters in the file name count more than letters in its folders, a match entirely in the
//!   name more still, the exact name (with or without its extension) most;
//! - the start of a path segment (after `/`), of a word (after `.`, `_`, `-`, a space) and a
//!   camel hump (`OC` for `OrdersController`) count more than a letter inside a word;
//! - consecutive letters count more than scattered ones; a shorter path wins a tie.
//!
//! Case is ignored (an exact case is a small bonus). Words of the query separated by spaces
//! must all match (`orders api` finds `src/Contoso.Shop.Api/OrdersController.cs`).
//!
//! The scoring is a small dynamic programme per path (query length × path length), so the
//! best placement of the letters is found, not the first one. Mirrored for the demo engine in
//! `src/lib/backend/demoFuzzy.ts` (same rules, same tests): change both together.

/// A path that matches, with its score and the matched characters.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PathMatch {
    pub score: i32,
    /// Indices of the matched characters in the path, in UTF-16 code units (as the UI's
    /// strings count them), ascending.
    pub positions: Vec<u32>,
}

/// A query, prepared once for many paths.
#[derive(Debug, Clone)]
pub struct Query {
    /// Words of the query, each as (lower case, original) characters.
    words: Vec<(Vec<char>, Vec<char>)>,
}

impl Query {
    pub fn new(text: &str) -> Self {
        let words = text
            .split_whitespace()
            .map(|w| {
                let original: Vec<char> = w.chars().collect();
                (original.iter().map(|c| lower(*c)).collect(), original)
            })
            .collect();
        Self { words }
    }

    pub fn is_empty(&self) -> bool {
        self.words.is_empty()
    }
}

fn lower(c: char) -> char {
    if c.is_ascii() {
        c.to_ascii_lowercase()
    } else {
        c.to_lowercase().next().unwrap_or(c)
    }
}

const NONE: i32 = i32::MIN / 2;

/// Bonus of matching the character at `j`: start of a segment, a word, a camel hump.
fn boundary(chars: &[char], j: usize) -> i32 {
    if j == 0 {
        return 8;
    }
    let (prev, cur) = (chars[j - 1], chars[j]);
    match prev {
        '/' | '\\' => 8,
        '.' | '_' | '-' | ' ' => 6,
        _ if prev.is_lowercase() && cur.is_uppercase() => 6,
        _ if !prev.is_ascii_digit() && cur.is_ascii_digit() => 3,
        _ => 0,
    }
}

/// Reusable buffers of the dynamic programme (one set per thread).
#[derive(Default)]
pub struct Scratch {
    chars: Vec<char>,
    lower: Vec<char>,
    bonus: Vec<i32>,
    score: Vec<i32>,
    from: Vec<u32>,
}

/// Best placement of one word of the query in the path; adds its positions (char indices).
fn score_word(
    scratch: &mut Scratch,
    word: &(Vec<char>, Vec<char>),
    name_start: usize,
    positions: &mut Vec<usize>,
) -> Option<i32> {
    let (query, original) = word;
    let (m, n) = (query.len(), scratch.chars.len());
    if m == 0 || m > n {
        return if m == 0 { Some(0) } else { None };
    }
    // Quick refusal: the letters must appear in order.
    let mut at = 0;
    for &q in query {
        at = scratch.lower[at..].iter().position(|&c| c == q)? + at + 1;
    }
    scratch.score.clear();
    scratch.score.resize(m * n, NONE);
    scratch.from.clear();
    scratch.from.resize(m * n, u32::MAX);
    let Scratch {
        chars,
        lower,
        bonus,
        score,
        from,
    } = scratch;
    // An upper-case letter of the query asks for that case: a small bonus when it matches.
    let gain = |i: usize, j: usize| {
        1 + bonus[j]
            + i32::from(original[i].is_uppercase() && chars[j] == original[i])
            + if j >= name_start { 3 } else { 0 }
    };
    for j in 0..n {
        if lower[j] == query[0] {
            score[j] = gain(0, j);
        }
    }
    for i in 1..m {
        // Best of the previous row strictly before j - 1 (a gap), and where it is.
        let (mut best, mut best_at) = (NONE, u32::MAX);
        for j in i..n {
            if j >= 2 && score[(i - 1) * n + j - 2] > best {
                best = score[(i - 1) * n + j - 2];
                best_at = (j - 2) as u32;
            }
            if lower[j] != query[i] {
                continue;
            }
            let here = gain(i, j);
            let consecutive = score[(i - 1) * n + j - 1];
            let (value, origin) = if consecutive > NONE && consecutive + 5 >= best - 2 {
                (consecutive + 5 + here, (j - 1) as u32)
            } else if best > NONE {
                (best - 2 + here, best_at)
            } else {
                continue;
            };
            score[i * n + j] = value;
            from[i * n + j] = origin;
        }
    }
    let row = (m - 1) * n;
    let (end, total) = (0..n)
        .filter(|&j| score[row + j] > NONE)
        .map(|j| (j, score[row + j]))
        .max_by_key(|&(j, s)| (s, std::cmp::Reverse(j)))?;
    let start = positions.len();
    let mut j = end;
    for i in (0..m).rev() {
        positions.push(j);
        if i > 0 {
            j = from[i * n + j] as usize;
        }
    }
    positions[start..].reverse();
    let first = positions[start];
    let mut total = total;
    if first >= name_start {
        // Entirely in the file name, all the more from its start.
        total += 15 + if first == name_start { 10 } else { 0 };
        let name: String = lower[name_start..].iter().collect();
        let word: String = query.iter().collect();
        let stem = name.split('.').next().unwrap_or(&name);
        if name == word || stem == word {
            total += 50;
        }
    }
    Some(total)
}

/// Score of `path` for `query` (`None`: no match). An empty query matches everything with 0.
pub fn score_path(query: &Query, path: &str, scratch: &mut Scratch) -> Option<PathMatch> {
    if query.is_empty() {
        return Some(PathMatch {
            score: 0,
            positions: Vec::new(),
        });
    }
    scratch.chars.clear();
    scratch.chars.extend(path.chars());
    scratch.lower.clear();
    scratch
        .lower
        .extend(scratch.chars.iter().map(|c| lower(*c)));
    let n = scratch.chars.len();
    let name_start = scratch
        .chars
        .iter()
        .rposition(|&c| c == '/' || c == '\\')
        .map_or(0, |i| i + 1);
    // The extension starts a word too, but `cs` of `.cs` is rarely what `c` means.
    let extension = scratch.chars[name_start..]
        .iter()
        .rposition(|&c| c == '.')
        .filter(|&i| i > 0)
        .map_or(n, |i| name_start + i + 1);
    scratch.bonus.clear();
    for j in 0..n {
        let b = if j == extension {
            1
        } else {
            boundary(&scratch.chars, j)
        };
        scratch.bonus.push(b);
    }
    let mut positions = Vec::new();
    let mut score = 0;
    for word in &query.words {
        score += score_word(scratch, word, name_start, &mut positions)?;
    }
    // Long paths lose a little: of two equal matches, the shallower file first.
    score -= (n / 12) as i32;
    positions.sort_unstable();
    positions.dedup();
    // Char indices → UTF-16 indices.
    let utf16 = if path.is_ascii() {
        positions.iter().map(|&p| p as u32).collect()
    } else {
        let mut offsets = Vec::with_capacity(n);
        let mut at = 0u32;
        for c in &scratch.chars {
            offsets.push(at);
            at += c.len_utf16() as u32;
        }
        positions.iter().map(|&p| offsets[p]).collect()
    };
    Some(PathMatch {
        score,
        positions: utf16,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rank<'a>(query: &str, paths: &[&'a str]) -> Vec<&'a str> {
        let q = Query::new(query);
        let mut scratch = Scratch::default();
        let mut scored: Vec<_> = paths
            .iter()
            .filter_map(|p| score_path(&q, p, &mut scratch).map(|m| (m.score, *p)))
            .collect();
        scored.sort_by(|a, b| b.0.cmp(&a.0).then(a.1.len().cmp(&b.1.len())));
        scored.into_iter().map(|(_, p)| p).collect()
    }

    const PATHS: &[&str] = &[
        "src/Contoso.Shop.Api/Controllers/OrdersController.cs",
        "src/Contoso.Shop.Api/Program.cs",
        "src/Contoso.Shop.Domain/Orders/Order.cs",
        "src/Contoso.Shop.Domain/Orders/OrderLine.cs",
        "src/Contoso.Shop.Web/src/app/orders/orders.component.ts",
        "docs/ordering.md",
        "README.md",
    ];

    #[test]
    fn prefers_the_file_name() {
        assert_eq!(
            rank("order", PATHS)[0],
            "src/Contoso.Shop.Domain/Orders/Order.cs"
        );
        assert_eq!(rank("program", PATHS)[0], "src/Contoso.Shop.Api/Program.cs");
        assert_eq!(rank("readme", PATHS)[0], "README.md");
    }

    #[test]
    fn camel_humps_and_word_starts() {
        assert_eq!(
            rank("oc", PATHS)[0],
            "src/Contoso.Shop.Api/Controllers/OrdersController.cs"
        );
        assert_eq!(
            rank("ol", PATHS)[0],
            "src/Contoso.Shop.Domain/Orders/OrderLine.cs"
        );
        assert_eq!(
            rank("ordcomp", PATHS)[0],
            "src/Contoso.Shop.Web/src/app/orders/orders.component.ts"
        );
    }

    #[test]
    fn path_segments_and_several_words() {
        assert_eq!(
            rank("domain/line", PATHS),
            ["src/Contoso.Shop.Domain/Orders/OrderLine.cs"]
        );
        assert_eq!(
            rank("api orders", PATHS),
            ["src/Contoso.Shop.Api/Controllers/OrdersController.cs"]
        );
        assert!(rank("zzz", PATHS).is_empty());
    }

    #[test]
    fn positions_in_utf16() {
        let q = Query::new("ab");
        let mut scratch = Scratch::default();
        let m = score_path(&q, "é/😀ab.txt", &mut scratch).unwrap();
        // é (1 unit), / (1), 😀 (2 units): `a` is at 4.
        assert_eq!(m.positions, [4, 5]);
        let m = score_path(&Query::new("oc"), "OrdersController.cs", &mut scratch).unwrap();
        assert_eq!(m.positions, [0, 6]);
        assert!(score_path(&Query::new(""), "x", &mut scratch).is_some());
    }

    #[test]
    fn scores_like_the_demo_engine() {
        // The same values in src/lib/backend/demoFuzzy.test.ts.
        let mut scratch = Scratch::default();
        let mut score = |q: &str, p: &str| score_path(&Query::new(q), p, &mut scratch).unwrap();
        let m = score("oc", "src/Api/OrdersController.cs");
        assert_eq!((m.score, m.positions), (43, vec![8, 14]));
        assert_eq!(score("order", PATHS[2]).score, 120);
        assert_eq!(score("api orders", PATHS[0]).score, 97);
    }
}
