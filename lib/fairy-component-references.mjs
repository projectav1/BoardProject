import { applyXmlOperations, parseXml, referenceAttributes, transitionResourceUrl } from './fairy-project.mjs';
import { RequestError } from './fairy-store.mjs';

function componentXml(text, path) {
  let component;
  try {
    component = parseXml(text);
  } catch (error) {
    throw new RequestError(422, 'resource_package_invalid', 'Kaynak paketi XML dosyası okunamadı.', { detail: error.message });
  }
  if (component.tag !== 'component') {
    throw new RequestError(422, 'resource_package_invalid', 'Bileşen dosyası component kökü içermeli.', { path });
  }
  return component;
}

function visitReferences(component, visit) {
  const nodes = [component];
  for (let index = 0; index < nodes.length; index++) {
    const node = nodes[index];
    const { tag, attrs, children } = node;
    if (attrs.src) visit({ id: attrs.src, packageId: attrs.pkg }, node, 'src', 0, attrs.src.length);
    for (const [attribute, value] of Object.entries(attrs)) {
      const cueUrl = transitionResourceUrl(tag, attrs, attribute);
      if (cueUrl || referenceAttributes.has(attribute) || (tag === 'gearIcon' && ['values', 'default'].includes(attribute)) ||
          (tag === 'property' && attribute === 'value' && attrs.propertyId === '1')) {
        const parts = cueUrl ? [cueUrl] : ['scrollBarRes', 'ptrRes'].includes(attribute) ? value.split(',') :
          attribute === 'values' ? value.split('|') : [value];
        let start = 0;
        for (const url of parts) {
          if (url.startsWith('ui://') && url.length > 5) visit({ url }, node, attribute, start, start + url.length);
          start += url.length + 1;
        }
      }
      for (const match of value.matchAll(/\[font=(?:"(ui:\/\/[^"\]]+)"|'(ui:\/\/[^'\]]+)'|(ui:\/\/[^\]\r\n]+))\]|\[img\](ui:\/\/[^\r\n]+?)\[\/img\]/dgi)) {
        const group = match.slice(1).findIndex(url => url !== undefined) + 1;
        visit({ url: match[group] }, node, attribute, ...match.indices[group]);
      }
      for (const match of value.matchAll(/<img(?=[\s/>])((?:"[^"]*"|'[^']*'|[^"'<>])*)>/dgi)) {
        const source = [...match[1].matchAll(/\s+([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/dg)]
          .findLast(([, name]) => name.toLowerCase() === 'src');
        const url = source && (source[2] ?? source[3]);
        if (url?.startsWith('ui://') && url.length > 5) {
          const span = source.indices[source[2] !== undefined ? 2 : 3];
          visit({ url }, node, attribute, span[0] + match.indices[1][0], span[1] + match.indices[1][0]);
        }
      }
    }
    nodes.push(...children);
  }
}

export function componentReferences(text, path) {
  const references = [];
  visitReferences(componentXml(text, path), reference => references.push(reference));
  return references;
}

export function rewriteComponentResources(text, path, resolve, destinationId) {
  const fields = new Map();
  const operations = [];
  visitReferences(componentXml(text, path), (reference, node, attribute, start, end) => {
    const target = resolve(reference, path);
    if (reference.id) {
      operations.push({ type: 'set', key: node.key, attribute: 'src', value: target.id });
      if (target.packageId === destinationId || target.moved) {
        if (Object.hasOwn(node.attrs, 'pkg')) operations.push({ type: 'set', key: node.key, attribute: 'pkg', value: null });
      }
      if (target.moved && Object.hasOwn(node.attrs, 'fileName')) {
        operations.push({ type: 'set', key: node.key, attribute: 'fileName', value: target.relative });
      }
      return;
    }
    const key = node.key + '/' + attribute;
    if (!fields.has(key)) fields.set(key, { node, attribute, edits: new Map() });
    fields.get(key).edits.set(start + ':' + end, { start, end, value: 'ui://' + destinationId + target.id });
  });
  for (const { node, attribute, edits } of fields.values()) {
    let value = node.attrs[attribute];
    for (const edit of [...edits.values()].sort((left, right) => right.start - left.start)) {
      value = value.slice(0, edit.start) + edit.value + value.slice(edit.end);
    }
    if (value !== node.attrs[attribute]) operations.push({ type: 'set', key: node.key, attribute, value });
  }
  return operations.length ? applyXmlOperations(text, operations) : text;
}
