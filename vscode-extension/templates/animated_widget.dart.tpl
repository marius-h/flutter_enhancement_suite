import 'package:flutter/material.dart';

class ${CamelCaseName} extends StatefulWidget {
  const ${CamelCaseName}({super.key});

  @override
  State<${CamelCaseName}> createState() => _${CamelCaseName}State();
}

class _${CamelCaseName}State extends State<${CamelCaseName}>
    with SingleTickerProviderStateMixin {
  late final AnimationController _controller;

  @override
  void initState() {
    super.initState();
    _controller = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 300),
    );
  }

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return const Placeholder();
  }
}
