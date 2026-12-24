import 'package:flutter/material.dart';
import 'theme.dart';

/// 旧页面（www/chat.js css() + 各主题）的公共令牌：圆角 / 间距 / 字号 / 字体
/// 新版所有页面都从这里取值，不在页面里写死数字
class R {
  /// 圆角
  static const double bubbleA = 3;      // AI 气泡左上
  static const double bubbleB = 12;     // 气泡其他三边
  static const double bubbleU = 3;      // 用户气泡右上
  static const double inputThumb = 8;   // 输入框缩略图 / 代码块
  static const double card = 10;       // 色卡 / 回忆卡
  static const double tag = 4;         // 标签 / 按钮
  static const double pill = 999;      // 圆点 / 胶囊

  /// 间距
  static const double xs = 4;
  static const double s = 8;
  static const double m = 12;
  static const double l = 14;
  static const double xl = 20;

  /// 页面边距：cl 14/16，cf 10/20，ci 8/14
  static const EdgeInsets clPad = EdgeInsets.fromLTRB(16, 14, 16, 14);
  static const EdgeInsets cfPad = EdgeInsets.fromLTRB(20, 10, 20, 28);
  static const EdgeInsets ciPad = EdgeInsets.fromLTRB(14, 8, 14, 14);
  static const EdgeInsets barPad = EdgeInsets.fromLTRB(14, 10, 14, 8);

  /// 字号（旧页面）
  static const double barTitle = 19;    // .cbar h1
  static const double barBtn = 14;
  static const double body = 15;        // --fsM 默认
  static const double msgSmall = 12;    // .m.e
  static const double name = 11;        // .nm
  static const double ts = 11;          // .mts
  static const double label = 12;       // .cf label
  static const double inputField = 15;
  static const double btn = 14;

  /// 字重 / 斜体
  static const FontWeight barTitleW = FontWeight.w500;
  static const FontWeight strong = FontWeight.w600;

  /// 字体族（v1 只保留系统；衬线/圆体按主题另加）
  static const String serif = 'Georgia';
  static const String mono = 'monospace';
}

/// 旧页面风格的字号：body (--fsM) 随 s/m/l 变
class Fs {
  final String id;
  final String label;
  final double body;
  const Fs(this.id, this.label, this.body);
  static const List<Fs> all = [
    Fs('s', '小', 13),
    Fs('m', '中', 15),
    Fs('l', '大', 17),
  ];
  static Fs of(String? id) {
    for (final f in all) {
      if (f.id == id) return f;
    }
    return all[1];
  }
}

/// 字体族：系统 / 衬线 / 圆体
class FontFamily {
  static String? of(String? id) {
    if (id == 'serif') return R.serif;
    return null;
  }
}

/// 旧页面字号：标题用 serif 斜体（Georgia, serif）
TextStyle oldTitleStyle(AppTheme th) => TextStyle(
      fontSize: R.barTitle,
      fontWeight: R.barTitleW,
      fontStyle: FontStyle.italic,
      fontFamily: R.serif,
      letterSpacing: 0.04 * R.barTitle,
      color: th.ink,
    );

/// AI 气泡：paper2 底 + line 边，3/12/12/12
BoxDecoration aiBubble(AppTheme th) => BoxDecoration(
      color: th.paper2,
      border: Border.all(color: th.line),
      borderRadius: const BorderRadius.only(
        topLeft: Radius.circular(R.bubbleA),
        topRight: Radius.circular(R.bubbleB),
        bottomLeft: Radius.circular(R.bubbleB),
        bottomRight: Radius.circular(R.bubbleB),
      ),
      boxShadow: [
        BoxShadow(color: th.ink.withValues(alpha: 0.14), blurRadius: 18, offset: const Offset(0, 10)),
      ],
    );

/// 用户气泡：accent 底，12/3/12/12
BoxDecoration userBubble(AppTheme th) => BoxDecoration(
      color: th.accent,
      borderRadius: const BorderRadius.only(
        topLeft: Radius.circular(R.bubbleB),
        topRight: Radius.circular(R.bubbleU),
        bottomLeft: Radius.circular(R.bubbleB),
        bottomRight: Radius.circular(R.bubbleB),
      ),
      boxShadow: [
        BoxShadow(color: th.accent.withValues(alpha: 0.45), blurRadius: 18, offset: const Offset(0, 10)),
      ],
    );

/// 输入框：无边框，只有底部 line，聚焦变 accent
InputDecoration oldFieldDeco(AppTheme th, {String? hint}) => InputDecoration(
      isDense: true,
      hintText: hint,
      hintStyle: TextStyle(color: th.soft.withValues(alpha: 0.6), fontSize: 14),
      filled: false,
      contentPadding: const EdgeInsets.symmetric(horizontal: 2, vertical: 8),
      enabledBorder: UnderlineInputBorder(borderSide: BorderSide(color: th.line)),
      focusedBorder: UnderlineInputBorder(borderSide: BorderSide(color: th.accent)),
    );
