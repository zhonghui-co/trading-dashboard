#!/bin/sh
cd "$(dirname "$0")/../../.." || exit 1
echo "导航样稿已归档，现打开正式工作台。"
exec ./启动交易工作台.command
