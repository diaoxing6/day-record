"""Build the Go linker's x64 Windows icon resource from the shared app artwork."""
from pathlib import Path
from struct import pack, unpack_from


def directory(*entries):
    header = pack('<IIHHHH', 0, 0, 0, 0, 0, len(entries))
    return header + b''.join(pack('<II', key, offset) for key, offset in entries)


def object_file(png):
    if not png.startswith(b'\x89PNG\r\n\x1a\n') or unpack_from('>II', png, 16) != (256, 256):
        raise ValueError('Expected a 256 x 256 PNG icon')
    # One 32-bit PNG icon. Windows encodes width and height 256 as zero.
    group = pack('<HHHBBBBHHIH', 0, 1, 1, 0, 0, 0, 0, 1, 32, len(png), 1)
    # IMAGE_RESOURCE_DIRECTORY hierarchy: type, ID, neutral language, data.
    sub = 0x80000000
    data = directory((3, sub | 32), (14, sub | 80))
    data += directory((1, sub | 56)) + directory((0, 128))
    data += directory((1, sub | 104)) + directory((0, 144))
    image = png + bytes(-len(png) % 4)
    data += pack('<IIII', 160, len(png), 0, 0)
    data += pack('<IIII', 160 + len(image), len(group), 0, 0)
    data += image + group

    # COFF object with one read-only .rsrc section and two ADDR32NB
    # relocations. Go's linker adds the final section RVA to each offset.
    relocs = b''.join(pack('<IIH', pos, 0, 3) for pos in (128, 144))
    symbol = pack('<8sIhHBB', b'.rsrc', 0, 1, 0, 3, 0)
    header = pack('<HHIIIHH', 0x8664, 1, 0, 60 + len(data) + len(relocs), 1, 0, 0)
    section = pack('<8sIIIIIIHHI', b'.rsrc', 0, 0, len(data), 60,
                   60 + len(data), 0, 2, 0, 0x40300040)
    return header + section + data + relocs + symbol + pack('<I', 4)


if __name__ == '__main__':
    here = Path(__file__).resolve().parent
    resource = object_file((here.parent / 'icon' / 'preview.png').read_bytes())
    (here / 'icon_windows_amd64.syso').write_bytes(resource)
