VERSION = "SZ-code-change-3"
# 深交所上市公司公告 2025-028 (2025-02-15). Same shareholders and share count.
CHANGES = {
    "000022.SZ": ("001872.SZ", "20181226", "深赤湾A"),
    "000043.SZ": ("001914.SZ", "20191216", "中航善达"),
    "300114.SZ": ("302132.SZ", "20250217", "中航电测"),
}
SOURCE = "https://disc.static.szse.cn/disc/disk03/finalpage/2025-02-15/cedb693a-f5ee-4463-9682-ea33d406b569.PDF"


def canonical(code):
    return CHANGES[code][0] if code in CHANGES else code


def lookup(term):
    for former,(current,_,former_name) in CHANGES.items():
        if term.upper() in (former,former[:6]) or term==former_name:
            return current
    return term
