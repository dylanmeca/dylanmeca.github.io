---
layout: none
---

{% capture paragraph_break %}
{% endcapture %}
var store = [
  {%- for c in site.collections -%}
    {%- if forloop.last -%}
      {%- assign l = true -%}
    {%- endif -%}
    {%- assign docs = c.docs | where_exp:'doc','doc.search != false' -%}
    {%- for doc in docs -%}
      {%- if doc.header.teaser -%}
        {%- capture teaser -%}{{ doc.header.teaser }}{%- endcapture -%}
      {%- else -%}
        {%- assign teaser = site.teaser -%}
      {%- endif -%}
      {
        "title": {{ doc.title | jsonify }},
        "description": {{ doc.description | default: doc.excerpt | newline_to_br | replace: '<br />', ' ' | strip_html | strip | truncatewords: 60 | jsonify }},
        {%- assign heading_parts = doc.content | split: '<h' -%}
        "headings": [
          {%- for part in heading_parts offset: 1 -%}
            {%- assign level = part | slice: 0, 1 -%}
            {%- assign boundary = part | slice: 1, 1 -%}
            {%- if level != '' and '123456' contains level -%}
              {%- if boundary == '>' or boundary == ' ' -%}
                {%- assign heading = part | split: '</h' | first | prepend: '<h' | strip_html | strip -%}
                {{ heading | jsonify }},
              {%- endif -%}
            {%- endif -%}
          {%- endfor -%}
        ],
        "ai_source": true,
        "date": {% if doc.date %}{{ doc.date | date: "%Y-%m-%d" | jsonify }}{% else %}null{% endif %},
        "excerpt":
          {%- if site.search_full_content == true -%}
            {{ doc.content | newline_to_br |
              replace:"<br />", " " |
              replace:"</p>", paragraph_break |
              replace:"</h1>", paragraph_break |
              replace:"</h2>", paragraph_break |
              replace:"</h3>", paragraph_break |
              replace:"</h4>", paragraph_break |
              replace:"</h5>", paragraph_break |
              replace:"</h6>", paragraph_break|
            replace:"</li>", paragraph_break | replace:"</pre>", paragraph_break | replace:"</blockquote>", paragraph_break | replace:"</div>", paragraph_break |
            strip_html | jsonify }},
          {%- else -%}
            {{ doc.content | newline_to_br |
              replace:"<br />", " " |
              replace:"</p>", paragraph_break |
              replace:"</h1>", paragraph_break |
              replace:"</h2>", paragraph_break |
              replace:"</h3>", paragraph_break |
              replace:"</h4>", paragraph_break |
              replace:"</h5>", paragraph_break |
              replace:"</h6>", paragraph_break|
            strip_html | truncatewords: 50 | jsonify }},
          {%- endif -%}
        "categories": {{ doc.categories | jsonify }},
        "tags": {{ doc.tags | jsonify }},
        "url": {{ doc.url | relative_url | jsonify }},
        "teaser": {% if teaser and teaser != "" %}{{ teaser | relative_url | jsonify }}{% elsif doc.header.image %}{{ doc.header.image | relative_url | jsonify }}{% else %}null{% endif %}
      },
    {%- endfor -%}
  {%- endfor -%}{%- if site.lunr.search_within_pages -%}
  {%- assign pages = site.pages | where_exp: 'doc', 'doc.search != false' | where_exp: 'doc', 'doc.title != null' -%}
  {%- for doc in pages -%}
    {%- if forloop.last -%}
      {%- assign l = true -%}
    {%- endif -%}
  {
    "title": {{ doc.title | jsonify }},
        "description": {{ doc.description | default: doc.excerpt | newline_to_br | replace: '<br />', ' ' | strip_html | strip | truncatewords: 60 | jsonify }},
        {%- assign heading_parts = doc.content | split: '<h' -%}
        "headings": [
          {%- for part in heading_parts offset: 1 -%}
            {%- assign level = part | slice: 0, 1 -%}
            {%- assign boundary = part | slice: 1, 1 -%}
            {%- if level != '' and '123456' contains level -%}
              {%- if boundary == '>' or boundary == ' ' -%}
                {%- assign heading = part | split: '</h' | first | prepend: '<h' | strip_html | strip -%}
                {{ heading | jsonify }},
              {%- endif -%}
            {%- endif -%}
          {%- endfor -%}
        ],
    "excerpt":
        {%- if site.search_full_content == true -%}
          {{ doc.content | newline_to_br |
            replace:"<br />", " " |
            replace:"</p>", paragraph_break |
            replace:"</h1>", paragraph_break |
            replace:"</h2>", paragraph_break |
            replace:"</h3>", paragraph_break |
            replace:"</h4>", paragraph_break |
            replace:"</h5>", paragraph_break |
            replace:"</h6>", paragraph_break|
          replace:"</li>", paragraph_break | replace:"</pre>", paragraph_break | replace:"</blockquote>", paragraph_break | replace:"</div>", paragraph_break |
            strip_html | jsonify }},
        {%- else -%}
          {{ doc.content | newline_to_br |
            replace:"<br />", " " |
            replace:"</p>", paragraph_break |
            replace:"</h1>", paragraph_break |
            replace:"</h2>", paragraph_break |
            replace:"</h3>", paragraph_break |
            replace:"</h4>", paragraph_break |
            replace:"</h5>", paragraph_break |
            replace:"</h6>", paragraph_break|
          strip_html | truncatewords: 50 | jsonify }},
        {%- endif -%}
      "url": {{ doc.url | absolute_url | jsonify }}
  },
  {%- endfor -%}
{%- endif -%}]
