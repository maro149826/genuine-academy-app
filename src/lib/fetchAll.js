// PostgREST는 한 번에 1000줄까지만 준다 → 끝까지 나눠 받는다. make()는 매번 새 쿼리를 만들어야 한다(정렬 포함).
export async function fetchAll(make) {
  const size = 1000;
  const rows = [];
  for (let from = 0; ; from += size) {
    const { data, error } = await make().range(from, from + size - 1);
    if (error) return { data: null, error };
    rows.push(...data);
    if (data.length < size) return { data: rows, error: null };
  }
}
