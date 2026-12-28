"""Render the original vector at native toolbar sizes with librsvg."""
from ctypes import CDLL, c_void_p, c_int, c_double,c_char_p
from pathlib import Path
folder=Path(__file__).resolve().parent/'extension/icons'
svg=CDLL('librsvg-2.so.2')
cairo=CDLL('libcairo.so.2')
svg.rsvg_handle_new_from_file.restype=c_void_p
cairo.cairo_image_surface_create.restype=c_void_p
cairo.cairo_create.restype=c_void_p
handle=c_void_p(svg.rsvg_handle_new_from_file(bytes(folder/'logo.svg'),None))
assert handle
for size in (16,24,32,48,64,128,256):
    surface=c_void_p(cairo.cairo_image_surface_create(0,size,size))
    cr=c_void_p(cairo.cairo_create(surface))
    cairo.cairo_scale(cr,c_double(size/128),c_double(size/128))
    assert svg.rsvg_handle_render_cairo(handle,cr)
    assert not cairo.cairo_surface_write_to_png(surface,bytes(folder/f'{size}.png'))
    cairo.cairo_destroy(cr)
    cairo.cairo_surface_destroy(surface)
