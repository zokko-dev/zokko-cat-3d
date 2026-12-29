// 毛の生データ → Alembic (Ogawa) の曲線。UE の groom_* 属性を付ける。
// 使い方: abc_groom in.raw out.abc   （in.raw は groom_to_abc.py が書く）
#include <Alembic/AbcCoreOgawa/All.h>
#include <Alembic/AbcGeom/All.h>
#include <cstdio>
#include <vector>
using namespace Alembic::AbcGeom;

template<class T> std::vector<T> take(FILE* f, size_t n)
{
    std::vector<T> v(n);
    if (n && fread(v.data(), sizeof(T), n, f) != n) { fprintf(stderr, "入力が短い\n"); exit(1); }
    return v;
}

int main(int c, char** a)
{
    FILE* f = c == 3 ? fopen(a[1], "rb") : nullptr;
    if (!f) { fprintf(stderr, "abc_groom in.raw out.abc\n"); return 1; }
    const auto head = take<int32_t>(f, 4);                    // 'KG01', 毛の本数, 点の数, 色は点ごとか
    if (head[0] != 0x3130474b) { fprintf(stderr, "形式が違う\n"); return 1; }
    const size_t n = head[1], p = head[2], colors = head[3] ? p : n;
    const auto count = take<int32_t>(f, n);
    const auto pos = take<V3f>(f, p);
    const auto width = take<float>(f, p);
    const auto uv = take<V2f>(f, n);
    const auto color = take<V3f>(f, colors);
    const auto group = take<int32_t>(f, n), clump = take<int32_t>(f, n), guide = take<int32_t>(f, n), id = take<int32_t>(f, n);

    OArchive archive(Alembic::AbcCoreOgawa::WriteArchive(), a[2]);
    OXform node(archive.getTop(), "Kijishiro");
    OCurves curves(node, "fur");
    OCurvesSchema& s = curves.getSchema();
    s.set(OCurvesSchema::Sample(P3fArraySample((const V3f*)pos.data(), p), Int32ArraySample(count.data(), n), kLinear, kNonPeriodic,
        OFloatGeomParam::Sample(FloatArraySample(width.data(), p), kVertexScope)));
    OCompoundProperty g = s.getArbGeomParams();
    OV2fGeomParam(g, "groom_root_uv", false, kUniformScope, 1).set({V2fArraySample(uv.data(), n), kUniformScope});
    const auto scope = head[3] ? kVertexScope : kUniformScope;
    OV3fGeomParam(g, "groom_color", false, scope, 1).set({V3fArraySample(color.data(), colors), scope});
    const auto ints = [&](const char* name, const std::vector<int32_t>& v) { OInt32GeomParam(g, name, false, kUniformScope, 1).set({Int32ArraySample(v.data(), n), kUniformScope}); };
    ints("groom_group_id", group);
    ints("groom_clumpid", clump);
    ints("groom_guide", guide);
    ints("groom_id", id);
    printf("%s: %zu strands, %zu points\n", a[2], n, p);
}
