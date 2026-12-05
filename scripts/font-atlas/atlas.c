#include <ft2build.h>
#include FT_FREETYPE_H
#include <emscripten/emscripten.h>

typedef struct {
    unsigned int width;
    unsigned int height;
    int pitch;
    const unsigned char* pixels;
} GlyphBitmap;

static FT_Library library;
static GlyphBitmap bitmap;

EMSCRIPTEN_KEEPALIVE FT_Face atlas_open(const unsigned char* bytes, unsigned int length) {
    FT_Face face;
    if (!library && FT_Init_FreeType(&library)) return 0;
    if (!bytes || !length || FT_New_Memory_Face(library, bytes, length, 0, &face)) return 0;
    return face;
}

EMSCRIPTEN_KEEPALIVE void atlas_close(FT_Face face) {
    if (face) FT_Done_Face(face);
}

EMSCRIPTEN_KEEPALIVE const GlyphBitmap* atlas_glyph(FT_Face face, unsigned int pixels, unsigned int codepoint) {
    if (!face || !pixels) return 0;
    unsigned int index = FT_Get_Char_Index(face, codepoint);
    if (!index || FT_Set_Pixel_Sizes(face, 0, pixels) ||
        FT_Load_Glyph(face, index, FT_LOAD_NO_HINTING | FT_LOAD_NO_BITMAP | FT_LOAD_RENDER | FT_LOAD_NO_SVG)) return 0;
    const FT_Bitmap* source = &face->glyph->bitmap;
    if (source->pixel_mode != FT_PIXEL_MODE_GRAY || source->pitch < 0 || !source->buffer) return 0;
    bitmap = (GlyphBitmap){ source->width, source->rows, source->pitch, source->buffer };
    return &bitmap;
}
