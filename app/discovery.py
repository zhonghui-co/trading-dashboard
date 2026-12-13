"""Explainable cross-sectional filters linking the market, sector and security on one date."""
from functools import lru_cache

from app import opportunity
from app import rotation

MARKET = {"any":"全部市场环境", "bull":"量能和活筹均为多头", "aligned":"量能和活筹同向变化且当日均上升"}
SECTOR = {"dual":"两口径五日活跃涨幅均高于全市场", "rising":"量能五日超额为正，且其排名较五日前上升",
          "broad":"上涨家数过半且广度较五个交易日前扩大", "any":"全部有归属的行业"}
STOCK = {"entry":"命中 B1、B2、首砖或单针至少一项", "trend":"五日股价上涨且收盘在白线和黄线上方",
         "quiet":"白线在黄线上方、当日量不超过此前最多20根有效日线最大量的一半", "any":"全部可研究成分股"}
ENTRY = {"B1","B2","首砖","单针"}


def settings(params):
    if not isinstance(params, dict):
        raise ValueError("联合筛选参数格式无效。")
    result = {}
    for key, default, choices in (("market","any",MARKET),("sector","dual",SECTOR),("stock","entry",STOCK)):
        value = params.get(key, default)
        if not isinstance(value, str) or value not in choices:
            raise ValueError("联合筛选条件无效。")
        result[key] = value
    return result


def positive(value):
    return value is not None and value > 0


def market_match(key, m):
    if key == "any":
        return True
    modes = (m["volume"], m["chips"])
    if key == "bull":
        return all(mode["regime"] == "多头" for mode in modes)
    return all(positive(mode["changePct"]) for mode in modes)


def sector_match(key, sector, rank):
    if key == "dual":
        return all(positive(sector[col]["excess5"]) for col in ("volume", "chips"))
    if key == "rising":
        return positive(rank.get("gain5")) and positive(sector["volume"]["excess5"])
    if key == "broad":
        breadth = sector["breadthPct"]
        return breadth is not None and breadth > 50 and positive(sector["breadthChange5"])
    return True


def stock_match(key, stock):
    if key == "entry":
        return not ENTRY.isdisjoint(stock["signals"])
    white, yellow = stock["distWhitePct"], stock["distYellowPct"]
    if key == "trend":
        return all(positive(value) for value in (stock["return5"], white, yellow))
    if key == "quiet":
        return (None not in (white, yellow, stock["volumeRatio"]) and white < yellow
                and 0 <= stock["volumeRatio"] <= 0.5)
    return True


@lru_cache(maxsize=32)
def _research(version, day, market, sector, stock):
    board = opportunity.board(day)
    criteria = [MARKET[market],SECTOR[sector],STOCK[stock]]
    result = dict(day=day, available=board["available"], settings=dict(market=market,sector=sector,stock=stock),
                  conditions=criteria, source=board["source"], version=version,
                  marketPass=False, totalSectors=len(board["sectors"]), matchedSectors=0,
                  universe=0, inSectors=0, total=0, rows=[])
    if not board["available"]:
        return result
    pool = opportunity.universe(day)
    result["universe"] = len(pool)
    result["marketPass"] = market_match(market, board["market"])
    if not result["marketPass"]:
        return result
    ranks = {row["id"]:row for row in rotation.panel(day,"volume")["rows"]}
    eligible = {item["id"]:item for item in board["sectors"]
                if sector_match(sector, item, ranks.get(item["id"], {}))}
    result["matchedSectors"] = len(eligible)
    for item in pool:
        group = eligible.get(item["sectorId"])
        if not group:
            continue
        result["inSectors"] += 1
        if not stock_match(stock,item):
            continue
        rank = ranks.get(group["id"], {})
        result["rows"].append(dict(code=item["code"],name=item["name"],sectorId=group["id"],sectorName=group["name"],
             volumeExcess=group["volume"]["excess5"],chipsExcess=group["chips"]["excess5"],
             breadth=group["breadthPct"],breadthChange5=group["breadthChange5"],gain5=rank.get("gain5"),
             return5=item["return5"],signals=item["signals"],volumeRatio=item["volumeRatio"]))
    def desc(value):
        return -value if value is not None else float("inf")
    result["rows"].sort(key=lambda r:(desc(r["volumeExcess"]),desc(r["return5"]),r["code"]))
    result["total"] = len(result["rows"])
    return result


def run(day, params, limit=30, offset=0):
    config = settings(params)
    if not 1 <= limit <= 100 or not 0 <= offset <= 100000:
        raise ValueError("分页范围无效。")
    result = _research(opportunity.current(),day,**config)
    return {**result,"rows":result["rows"][offset:offset+limit],"offset":offset,"limit":limit}


def freeze(day, code, params):
    config = settings(params)
    result = _research(opportunity.current(),day,**config)
    for rank, row in enumerate(result["rows"],1):
        if row["code"] == code:
            return dict(title="市场、行业与个股联合筛选", conditions=result["conditions"],settings=config,
                        matchedSectors=result["matchedSectors"], matchedStocks=result["total"],rank=rank,
                        version=result["version"],row=row)
    raise ValueError("此标的未命中当日选定条件，请刷新研究结果。")
