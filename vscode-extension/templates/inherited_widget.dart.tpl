import 'package:flutter/material.dart';

class ${CamelCaseName} extends InheritedWidget {
  const ${CamelCaseName}({
    super.key,
    required this.object,
    required super.child,
  });

  final Object object;

  static ${CamelCaseName}? maybeOf(BuildContext context) {
    return context.dependOnInheritedWidgetOfExactType<${CamelCaseName}>();
  }

  static ${CamelCaseName} of(BuildContext context) {
    final ${CamelCaseName}? result = maybeOf(context);
    assert(result != null, 'No ${CamelCaseName} found in context');
    return result!;
  }

  @override
  bool updateShouldNotify(${CamelCaseName} oldWidget) {
    return object != oldWidget.object;
  }
}
